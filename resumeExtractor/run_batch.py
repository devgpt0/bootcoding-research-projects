"""Parse many resumes automatically and write them to ONE CSV (one row per resume).

One-off run over everything in a folder (8 files at a time):
    python run_batch.py --folder resumes --out candidates.csv --workers 8
Keep running and pick up new resumes as they arrive (checks every 60 s):
    python run_batch.py --folder resumes --out candidates.csv --workers 8 --watch
Azure Blob instead of a folder:
    python run_batch.py --source azure --container resumes --prefix inbox/ --out candidates.csv --watch
AWS S3 instead of a folder (uses .env or CLI flags):
    python run_batch.py --source s3 --bucket my-resumes-bucket --out candidates.csv

Files already processed are remembered in <out>.done.json and skipped next time (use --force to redo all).
New rows are APPENDED to the CSV, so you can keep dropping resumes in.
"""
import argparse
import contextlib
import csv
import hashlib
import io
import json
import os
import re
import sys
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor, as_completed
from urllib.parse import urlparse
from xml.etree import ElementTree

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "src"))
from resume_parser import parse_resume  # noqa: E402
from storage import LocalSource, AzureBlobSource, S3Source  # noqa: E402
from text_reader import file_to_text  # noqa: E402
from ollama_enrichment import ENRICHABLE_FIELDS, enrich_empty_fields  # noqa: E402
from db import ensure_sqlite_database, open_candidate_store, save_sqlite_candidate  # noqa: E402
from llm_inference import find_missing_social_profiles_with_retry, infer_role_with_retry  # noqa: E402

# Education groups: Class 10 (Primary), Class 12 (Intermediate), and college/university (Higher).
EDU_STAGE_COLS = [f"{stage}_{field}" for stage in ("primary", "intermediate", "higher")
                  for field in ("qualification", "institution", "score", "year")]
COLUMNS = (["file", "name", "mobile", "email", "linkedin", "github", "role", "summary"] + EDU_STAGE_COLS +
           ["education_duration", "technical_skills", "programming_language", "experience_years", "experience_details",
            "intern_duration", "intern_months", "intern_experience", "location", "projects", "certifications",
            "achievements", "notes", "content_hash"
             ])

PROGRAMMING_LANGUAGES = {
    "python": "Python", "java": "Java", "javascript": "JavaScript", "typescript": "TypeScript",
    "c++": "C++", "c#": "C#", "c": "C", "go": "Go", "golang": "Go", "rust": "Rust",
    "ruby": "Ruby", "php": "PHP", "kotlin": "Kotlin", "swift": "Swift", "scala": "Scala",
    "r": "R", "matlab": "MATLAB", "sql": "SQL", "bash": "Bash", "shell": "Shell",
    "perl": "Perl", "dart": "Dart", "lua": "Lua", "objective-c": "Objective-C",
}


def _programming_languages(skills):
    """Keep known programming/query languages found in parsed technical skills."""
    text = "; ".join(skills) if not isinstance(skills, str) else skills
    found = []
    for alias, canonical in PROGRAMMING_LANGUAGES.items():
        if alias == "r":
            match = re.search(r"\b(?:R\s+(?:programming|language)|RStudio)\b", text, re.I)
        else:
            match = re.search(rf"(?<![\w+#]){re.escape(alias)}(?![\w+#])", text, re.I)
        if match and canonical not in found:
            found.append(canonical)
    return "; ".join(found)


def _edu_duration(education):
    out = []
    for e in education:
        span = f"{e['start']} - {e['end']}" if e["start"] and e["end"] else (e["end"] or e["start"])
        out.append(f"{e['degree'] or e['college']}: {span}" if span else (e["degree"] or e["college"]))
    return "; ".join(out)


def format_phone(phone):
    """Keep the mobile value as digits only, without country code or separators."""
    if not phone:
        return ""
    d = "".join(c for c in phone if c.isdigit())
    if len(d) == 12 and d.startswith("91"):
        d = d[2:]
    elif len(d) == 11 and d.startswith("0"):
        d = d[1:]
    return d


def _education_stage(entry):
    """Identify an education record from its explicit degree/class label."""
    text = f"{entry.get('degree', '') or ''} {entry.get('college', '') or ''}".lower()
    if re.search(r"\b(?:12th|class\s*(?:12|xii)|xii|hsc|intermediate|higher\s+secondary|senior\s+secondary)\b", text):
        return "intermediate"
    if re.search(r"\b(?:10th|class\s*(?:10|x)|x|ssc|matric(?:ulation)?|secondary)\b", text):
        return "primary"
    if re.search(r"\b(?:b\.?tech|m\.?tech|b\.?e\.?|m\.?e\.?|b\.?sc|m\.?sc|b\.?ca|m\.?ca|b\.?com|m\.?com|bba|mba|bachelor|master|ph\.?d|diploma|pgdm|b\.?arch)\b", text):
        return "higher"
    return "other"


def _normalized_education(education):
    """Present the highest qualification first and normalize school-level degree labels."""
    selected = {stage: None for stage in ("higher", "intermediate", "primary")}
    other = []
    for entry in education:
        stage = _education_stage(entry)
        if stage == "other":
            other.append(dict(entry))
        elif selected[stage] is None:
            selected[stage] = dict(entry)
    ordered = [selected[stage] for stage in ("higher", "intermediate", "primary") if selected[stage]] + other
    for entry in ordered:
        stage = _education_stage(entry)
        if stage == "intermediate":
            entry["degree"] = "12th Standard"
        elif stage == "primary":
            entry["degree"] = "10th Standard"
    return ordered


def _education_stages(education):
    """Map parsed records into explicit Class 10, Class 12, and higher-education columns."""
    stages = {stage: {field: "" for field in ("qualification", "institution", "score", "year")}
              for stage in ("primary", "intermediate", "higher")}
    for entry in education:
        stage = _education_stage(entry)
        if stage == "other" or stages[stage]["qualification"]:
            continue
        stages[stage] = {
            "qualification": entry.get("degree", "") or "",
            "institution": entry.get("college", "") or "",
            "score": entry.get("grade", "") or "",
            "year": entry.get("end", "") or entry.get("start", "") or "",
        }
    return {f"{stage}_{field}": value for stage, values in stages.items()
            for field, value in values.items()}


def to_row(file, p):
    education = _normalized_education(p["education"])
    row = {
        "file": file,
        "name": p["name"] or "",
        "mobile": format_phone(p["phone"]),
        "email": p["email"] or "",
        "linkedin": p["linkedin"] or "",
        "github": p["github"] or "",
        "role": p["role"] or "",
        "summary": p["summary"] or "",
        **_education_stages(education),
        "education_duration": _edu_duration(education),
        "technical_skills": "; ".join(p["skills"]),
        "programming_language": _programming_languages(p["skills"]),
        "experience_years": (p["total_experience_years"] if p.get("experience_method") != "none" else ""),
        "experience_details": "; ".join(p["experience_details"]),
        "intern_duration": "; ".join(p["internship_durations"]),
        "intern_months": p["internship_months"] or "",
        "intern_experience": "; ".join(p["internship_details"]),
        "location": p["location"] or "",
        "projects": "; ".join(x["name"] for x in p["projects"]),
        "certifications": "; ".join(p["certifications"]),
        "achievements": "; ".join(p["achievements"]),
        "notes": "; ".join(p["notes"]),
    }
    return row


DUMP_DIR = None  # set by --dump-text: saves the text textract extracts from each resume
LLM_FIELDS = []
LLM_MODEL = "qwen3.5:4b"
GPT_ROLE = False
GPT_PROFILES = False
GPT_MODEL = "gpt-4.1-mini"
GPT_FALLBACK_MODEL = ""


def _embedded_profile_links(name, data):
    """Read PDF/DOCX hyperlink targets hidden behind labels such as GitHub."""
    urls = []
    try:
        suffix = os.path.splitext(name)[1].lower()
        if suffix == ".pdf":
            from pypdf import PdfReader
            for page in PdfReader(io.BytesIO(data)).pages:
                for ref in page.get("/Annots", []):
                    action = ref.get_object().get("/A")
                    if action and action.get("/URI"):
                        urls.append(str(action["/URI"]))
        elif suffix == ".docx":
            with zipfile.ZipFile(io.BytesIO(data)) as archive:
                rels = ElementTree.fromstring(archive.read("word/_rels/document.xml.rels"))
                urls.extend(rel.attrib["Target"] for rel in rels
                            if rel.attrib.get("TargetMode") == "External"
                            and rel.attrib.get("Type", "").endswith("/hyperlink")
                            and rel.attrib.get("Target"))
    except (ImportError, OSError, ValueError, KeyError, zipfile.BadZipFile):
        pass
    found = {}
    for url in urls:
        parsed = urlparse(url if url.startswith(("http://", "https://")) else "https://" + url)
        host = (parsed.hostname or "").lower()
        path = [part for part in parsed.path.split("/") if part]
        if host in {"linkedin.com", "www.linkedin.com"} and len(path) == 2 and path[0].lower() == "in":
            found.setdefault("linkedin", url)
        elif host in {"github.com", "www.github.com"} and len(path) == 1:
            found.setdefault("github", url)
    return found


def _looks_like_resume(parsed):
    """Reject obvious non-resume PDFs instead of saving their titles as candidate names."""
    sections = set(parsed.get("sections_found", []))
    structural_sections = sections & {
        "education", "experience", "internship", "skills", "projects", "summary",
        "certifications", "achievements",
    }
    has_contact = any(parsed.get(field) for field in ("email", "phone", "linkedin", "github"))
    evidence = {
        "education": bool(parsed.get("education")),
        "work": bool(parsed.get("experience_details") or parsed.get("internship_details")),
        "skills": len(parsed.get("skills") or []) >= 3,
        "projects": bool(parsed.get("projects")),
        "summary": len((parsed.get("summary") or "").strip()) >= 45,
    }
    core_count = sum(evidence.values())
    if has_contact and (core_count >= 1 or structural_sections):
        return True
    if core_count >= 2 and (parsed.get("name") or len(structural_sections) >= 2):
        return True
    return len(structural_sections) >= 3 and bool(parsed.get("name"))


def process_one(src, name):
    try:
        data = src.read(name)
        # PostgreSQL text columns reject NUL characters sometimes present in extracted PDF text.
        text = file_to_text(name, data).replace("\x00", "")
        normalized_text = " ".join(text.casefold().split())
        content_hash = hashlib.sha256(normalized_text.encode("utf-8")).hexdigest()
        if DUMP_DIR:
            os.makedirs(DUMP_DIR, exist_ok=True)
            with open(os.path.join(DUMP_DIR, os.path.basename(name) + ".txt"), "w", encoding="utf-8") as fh:
                fh.write(text)
        if not text.strip():
            raise RuntimeError("No text extracted from file")
        parsed = parse_resume(text)
        if not _looks_like_resume(parsed):
            return {"file": name, "_skip_reason": "insufficient resume evidence"}
        row = to_row(name, parsed)
        for field, url in _embedded_profile_links(name, data).items():
            if not row[field]:
                row[field] = url
        row["content_hash"] = content_hash
        if LLM_FIELDS:
            try:
                row.update(enrich_empty_fields(text, row, LLM_FIELDS, model=LLM_MODEL))
            except Exception as exc:
                row["_llm_error"] = str(exc)
        if GPT_ROLE and not row["role"]:
            try:
                row["role"] = infer_role_with_retry(row, GPT_MODEL, GPT_FALLBACK_MODEL)
            except Exception as exc:
                row["_llm_error"] = f"GPT role inference: {exc}"
        if GPT_PROFILES and (not row["linkedin"] or not row["github"]):
            try:
                missing = [field for field in ("linkedin", "github") if not row[field]]
                profiles = find_missing_social_profiles_with_retry(row, GPT_MODEL, fields=missing)
                for field in missing:
                    if profiles.get(field):
                        row[field] = str(profiles[field])
            except Exception as exc:
                message = f"GPT profile search: {exc}"
                row["_llm_error"] = "; ".join(filter(None, (row.get("_llm_error", ""), message)))
        return row
    except Exception as exc:  # a bad file never stops the batch; it gets a row with the error
        return {**{c: "" for c in COLUMNS}, "file": name, "_processing_error": str(exc)}


def load_done(path):
    try:
        with open(path, encoding="utf-8") as f:
            return set(json.load(f))
    except (OSError, ValueError):
        return set()


def ensure_database(db):
    """Create/update the SQLite table and migrate away obsolete edu1/edu2/edu3 columns."""
    ensure_sqlite_database(db, COLUMNS)


def save_candidate(db, row):
    save_sqlite_candidate(db, COLUMNS, row)


def run_once(src, out, workers, done, done_path, db_path, db_url=None, table_name=None, force=False, limit=0, target_rows=0):
    all_files = src.list()
    if limit > 0 and not target_rows:
        all_files = all_files[:limit]
    store, db_label = open_candidate_store(COLUMNS, db_path, db_url, table_name)
    with store:
        current_rows = len(store.existing_files()) if target_rows else 0
        if target_rows and current_rows >= target_rows:
            print(f"Database already contains {current_rows} rows (target: {target_rows}).")
            return 0
        if out is None:
            effective_done = set() if force else store.existing_files()
        else:
            effective_done = done
        todo = [name for name in all_files if name not in effective_done]
        if not todo:
            return 0

        started = time.time()
        new_file = bool(out) and (not os.path.exists(out) or os.path.getsize(out) == 0)
        csv_ctx = (
            open(out, "a", newline="", encoding="utf-8-sig" if new_file else "utf-8")
            if out else contextlib.nullcontext()
        )
        completed = saved = duplicates = skipped = failed = 0
        report_every = max(10, min(25, workers * 2))
        chunk_size = max(16, workers * 4)
        with csv_ctx as f:
            writer = csv.DictWriter(f, fieldnames=COLUMNS) if f is not None else None
            if writer is not None and new_file:
                writer.writeheader()
            offset = 0
            while offset < len(todo):
                remaining = target_rows - current_rows - saved if target_rows else chunk_size
                if target_rows and remaining <= 0:
                    break
                chunk = todo[offset:offset + min(chunk_size, remaining)]
                offset += len(chunk)
                with ThreadPoolExecutor(max_workers=workers) as executor:
                    futures = {executor.submit(process_one, src, name): name for name in chunk}
                    for future in as_completed(futures):
                        name = futures[future]
                        try:
                            row = future.result()
                        except Exception as exc:
                            row = {"file": name, "_processing_error": str(exc)}
                        completed += 1
                        if row.get("_processing_error"):
                            failed += 1
                            print(f"FAILED {name}: {row['_processing_error']}", file=sys.stderr)
                            continue
                        if row.get("_skip_reason"):
                            skipped += 1
                            done.add(name)
                            continue
                        if writer is not None:
                            writer.writerow({column: row.get(column, "") for column in COLUMNS})
                            f.flush()
                        if store.save(row):
                            saved += 1
                        else:
                            duplicates += 1
                        done.add(name)
                        if completed % report_every == 0:
                            store.commit()
                            print(
                                f"  {completed}/{len(todo)} files; {saved} rows saved, "
                                f"{duplicates} duplicate files, {skipped} non-resumes skipped, {failed} failed"
                            )
                # Commit each bounded work chunk so an interrupt cannot discard the whole batch.
                store.commit()

        if done_path:
            with open(done_path, "w", encoding="utf-8") as fh:
                json.dump(sorted(done), fh)
    dest = f"{out}; database updated -> {db_label}" if out else f"database updated -> {db_label}"
    print(
        f"Finished {completed} files in {time.time() - started:.1f}s -> {dest}. "
        f"Saved {saved} unique rows; skipped {skipped} non-resumes; "
        f"deduplicated {duplicates}; failed {failed}."
    )
    return completed


def _load_env():
    """Load environment variables from resume_parser/.env or repo-root .env if present."""
    try:
        from dotenv import load_dotenv
    except ImportError:
        return
    base_dir = os.path.dirname(os.path.abspath(__file__))
    for candidate in (os.path.join(base_dir, ".env"), os.path.join(os.path.dirname(base_dir), ".env")):
        if os.path.exists(candidate):
            load_dotenv(candidate, override=False)


def _build_source(args):
    if args.source == "local":
        return LocalSource(args.folder)
    if args.source == "azure":
        if not args.container:
            sys.exit("--container is required when --source azure is used.")
        return AzureBlobSource(args.container, args.prefix)
    if args.source == "s3":
        try:
            return S3Source(bucket=args.bucket, prefix=args.prefix or None)
        except ValueError as exc:
            sys.exit(str(exc))
    sys.exit(f"Unsupported source: {args.source}")


def main():
    _load_env()
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", choices=["local", "azure", "s3"], default="local")
    ap.add_argument("--folder", default="resumes", help="local folder (source=local)")
    ap.add_argument("--container", help="Azure container (source=azure)")
    ap.add_argument("--bucket", default=None, help="AWS S3 bucket (source=s3; defaults to S3_BUCKET env var)")
    ap.add_argument("--prefix", default="", help="S3 key prefix or Azure blob prefix")
    ap.add_argument("--out", default="candidates.csv")
    ap.add_argument("--no-csv", action="store_true", help="Do not write local CSV or .done.json files; store in database only")
    ap.add_argument("--db", default="candidates.db", help="SQLite database path for parsed candidates")
    ap.add_argument("--db-url", default=None, help="PostgreSQL/SQLAlchemy URL (overrides --db; defaults to DATABASE_URL or PG* env vars)")
    ap.add_argument("--table", default=None, help="Target database table name (defaults to DB_TABLE env var or 'candidates')")
    ap.add_argument("--workers", type=int, default=8, help="resumes processed at the same time")
    ap.add_argument("--limit", type=int, default=0, help="process at most this many files (0 means no limit)")
    ap.add_argument("--target-rows", type=int, default=0,
                    help="keep reading files until the database has this many unique rows, or input is exhausted")
    ap.add_argument("--watch", action="store_true", help="keep running and pick up new resumes")
    ap.add_argument("--interval", type=int, default=60, help="seconds between checks in --watch mode")
    ap.add_argument("--force", action="store_true", help="ignore the done-list and reprocess everything")
    ap.add_argument("--dump-text", metavar="DIR", help="also save the extracted text of each resume into DIR (for debugging)")
    ap.add_argument("--ollama-fill", action="store_true",
                     help="ask local Ollama to fill selected blank fields (email/phone are never sent)")
    ap.add_argument("--ollama-model", default=os.environ.get("OLLAMA_MODEL", "qwen3.5:4b"),
                     help="local Ollama model name (default: qwen3.5:4b or OLLAMA_MODEL)")
    ap.add_argument("--gpt-role", action="store_true", help="infer a blank role with GPT")
    ap.add_argument("--gpt-profiles", action="store_true", help="search for missing LinkedIn and GitHub profiles with GPT")
    ap.add_argument("--gpt-model", default=os.environ.get("OPENAI_MODEL", "gpt-4.1-mini"), help="OpenAI model")
    ap.add_argument("--gpt-fallback-model", default=os.environ.get("OPENAI_FALLBACK_MODEL", ""), help="optional role inference fallback model")
    a = ap.parse_args()
    if a.target_rows < 0:
        ap.error("--target-rows must be zero or greater")
    if a.target_rows and a.force:
        ap.error("--target-rows cannot be combined with --force")
    global DUMP_DIR
    DUMP_DIR = a.dump_text
    global LLM_FIELDS, LLM_MODEL
    global GPT_ROLE, GPT_PROFILES, GPT_MODEL, GPT_FALLBACK_MODEL
    GPT_ROLE, GPT_PROFILES = a.gpt_role, a.gpt_profiles
    GPT_MODEL, GPT_FALLBACK_MODEL = a.gpt_model, a.gpt_fallback_model
    if (GPT_ROLE or GPT_PROFILES) and not os.environ.get("OPENAI_API_KEY"):
        sys.exit("Set OPENAI_API_KEY in .env to use --gpt-role or --gpt-profiles.")
    if a.ollama_fill:
        print("Columns Qwen may fill (only if blank):")
        print(", ".join(sorted(ENRICHABLE_FIELDS)))
        chosen = input("Enter comma-separated column names, or 'all': ").strip()
        if chosen.lower() == "all":
            LLM_FIELDS = sorted(ENRICHABLE_FIELDS)
        else:
            LLM_FIELDS = [field.strip() for field in chosen.split(",") if field.strip()]
        invalid = sorted(set(LLM_FIELDS) - ENRICHABLE_FIELDS)
        if invalid:
            sys.exit("Unsupported or protected columns: " + ", ".join(invalid))
        if not LLM_FIELDS:
            sys.exit("No columns selected; nothing was processed.")
        LLM_MODEL = a.ollama_model
        print(f"Using local Ollama model {LLM_MODEL}; contact details will be redacted before each request.")

    src = _build_source(a)
    out_path = None if a.no_csv else a.out
    done_path = None if a.no_csv else (a.out + ".done.json")
    if out_path:
        if os.path.exists(out_path):  # Windows may prevent writes while another program has the file open
            try:
                open(out_path, "a").close()
            except PermissionError:
                sys.exit(f"\nCannot write {out_path}: it is open in another program.\n"
                         f"Close it there, then run this command again.")
        if a.force and os.path.exists(out_path):
            os.remove(out_path)
    done = set() if (a.force or not done_path) else load_done(done_path)

    workers = 1 if (LLM_FIELDS or GPT_ROLE or GPT_PROFILES) else a.workers
    processed = run_once(src, out_path, workers, done, done_path, a.db, a.db_url, a.table,
                         force=a.force, limit=a.limit, target_rows=a.target_rows)
    if processed == 0 and not a.watch:
        print("No new resumes found to process.")
    while a.watch:
        time.sleep(a.interval)
        run_once(src, out_path, workers, done, done_path, a.db, a.db_url, a.table,
                 force=a.force, limit=a.limit, target_rows=a.target_rows)


if __name__ == "__main__":
    main()
