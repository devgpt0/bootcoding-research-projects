"""Parse many resumes automatically and write them to ONE CSV (one row per resume).

One-off run over everything in a folder (8 files at a time):
    python run_batch.py --folder resumes --out candidates.csv --workers 8
Keep running and pick up new resumes as they arrive (checks every 60 s):
    python run_batch.py --folder resumes --out candidates.csv --workers 8 --watch
Azure Blob instead of a folder:
    python run_batch.py --source azure --container resumes --prefix inbox/ --out candidates.csv --watch

Files already processed are remembered in <out>.done.json and skipped next time (use --force to redo all).
New rows are APPENDED to the CSV, so you can keep dropping resumes in.
"""
import argparse
import csv
import json
import os
import re
import sqlite3
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "src"))
from resume_parser import parse_resume  # noqa: E402
from storage import LocalSource, AzureBlobSource  # noqa: E402
from text_reader import file_to_text  # noqa: E402
from ollama_enrichment import ENRICHABLE_FIELDS, enrich_empty_fields  # noqa: E402

# Education groups: Class 10 (Primary), Class 12 (Intermediate), and college/university (Higher).
EDU_STAGE_COLS = [f"{stage}_{field}" for stage in ("primary", "intermediate", "higher")
                  for field in ("qualification", "institution", "score", "year")]
COLUMNS = (["file", "name", "mobile", "email", "linkedin", "github", "role", "summary"] + EDU_STAGE_COLS +
           ["education_duration", "technical_skills", "languages", "experience_years", "experience_details",
            "intern_duration", "intern_months", "intern_experience", "location", "projects", "certifications",
            "achievements", "notes", "error", "llm_error"
             ])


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
        "languages": "; ".join(p["languages"]),
        "experience_years": p["total_experience_years"],
        "experience_details": "; ".join(p["experience_details"]),
        "intern_duration": "; ".join(p["internship_durations"]),
        "intern_months": p["internship_months"] or "",
        "intern_experience": "; ".join(p["internship_details"]),
        "location": p["location"] or "",
        "projects": "; ".join(x["name"] for x in p["projects"]),
        "certifications": "; ".join(p["certifications"]),
        "achievements": "; ".join(p["achievements"]),
        "notes": "; ".join(p["notes"]),
        "error": "",
        "llm_error": "",
    }
    return row


DUMP_DIR = None  # set by --dump-text: saves the text textract extracts from each resume
LLM_FIELDS = []
LLM_MODEL = "qwen3.5:4b"


def process_one(src, name):
    try:
        text = file_to_text(name, src.read(name))
        if DUMP_DIR:
            os.makedirs(DUMP_DIR, exist_ok=True)
            with open(os.path.join(DUMP_DIR, os.path.basename(name) + ".txt"), "w", encoding="utf-8") as fh:
                fh.write(text)
        row = to_row(name, parse_resume(text))
        if LLM_FIELDS:
            try:
                row.update(enrich_empty_fields(text, row, LLM_FIELDS, model=LLM_MODEL))
            except Exception as exc:
                row["llm_error"] = str(exc)
        return row
    except Exception as exc:  # a bad file never stops the batch; it gets a row with the error
        return {**{c: "" for c in COLUMNS}, "file": name, "error": str(exc), "llm_error": ""}


def load_done(path):
    try:
        with open(path, encoding="utf-8") as f:
            return set(json.load(f))
    except (OSError, ValueError):
        return set()


def ensure_database(db):
    """Create/update the SQLite table and migrate away obsolete edu1/edu2/edu3 columns."""
    definitions = [f'"{column}" ' + ("REAL" if column == "experience_years" else "TEXT")
                   for column in COLUMNS if column != "file"]

    def create_table(table_name):
        db.execute(
            f'CREATE TABLE "{table_name}" ('
            '"file" TEXT PRIMARY KEY, ' + ", ".join(definitions) +
            ', "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)'
        )

    exists = db.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='candidates'"
    ).fetchone()
    if not exists:
        create_table("candidates")
        return

    existing = {row[1] for row in db.execute('PRAGMA table_info(candidates)')}
    legacy = {column for column in existing
              if re.fullmatch(r"edu[1-3]_(?:degree|college|start|end|grade)", column)
              or re.fullmatch(r"secondary_(?:qualification|institution|score|year)", column)}
    if legacy:
        # Rebuild the table with the named education columns, copying every current field
        # that still exists so candidate/contact and other parsed data are preserved.
        temp_table = "candidates__education_migration"
        db.execute(f'DROP TABLE IF EXISTS "{temp_table}"')
        create_table(temp_table)
        keep = [column for column in [*COLUMNS, "updated_at"] if column in existing]
        quoted = ", ".join(f'"{column}"' for column in keep)
        db.execute(
            f'INSERT INTO "{temp_table}" ({quoted}) SELECT {quoted} FROM candidates'
        )
        db.execute('DROP TABLE candidates')
        db.execute(f'ALTER TABLE "{temp_table}" RENAME TO candidates')
        existing = {row[1] for row in db.execute('PRAGMA table_info(candidates)')}

    for column in COLUMNS:
        if column not in existing:
            kind = "REAL" if column == "experience_years" else "TEXT"
            db.execute(f'ALTER TABLE candidates ADD COLUMN "{column}" {kind}')


def save_candidate(db, row):
    columns = COLUMNS
    names = ", ".join(f'"{column}"' for column in columns)
    placeholders = ", ".join("?" for _ in columns)
    updates = ", ".join(
        f'"{column}" = excluded."{column}"' for column in columns if column != "file"
    )
    db.execute(
        f'INSERT INTO candidates ({names}) VALUES ({placeholders}) '
        f'ON CONFLICT("file") DO UPDATE SET {updates}, "updated_at" = CURRENT_TIMESTAMP',
        [row.get(column, "") for column in columns],
    )


def run_once(src, out, workers, done, done_path, db_path):
    todo = [n for n in src.list() if n not in done]
    if not todo:
        return 0
    t0 = time.time()
    new_file = not os.path.exists(out) or os.path.getsize(out) == 0
    with sqlite3.connect(db_path) as db:
        ensure_database(db)
        with open(out, "a", newline="", encoding="utf-8-sig" if new_file else "utf-8") as f:
            w = csv.DictWriter(f, fieldnames=COLUMNS)
            if new_file:
                w.writeheader()
            with ThreadPoolExecutor(max_workers=workers) as ex:
                futs = {ex.submit(process_one, src, n): n for n in todo}
                for i, fut in enumerate(as_completed(futs), 1):
                    row = fut.result()
                    w.writerow(row)
                    save_candidate(db, row)
                    f.flush()
                    done.add(futs[fut])
                    if row["error"]:
                        print(f"FAILED {futs[fut]}: {row['error']}", file=sys.stderr)
                    if row["llm_error"]:
                        print(f"OLLAMA FAILED {futs[fut]}: {row['llm_error']}", file=sys.stderr)
                    if i % 50 == 0:
                        print(f"  {i}/{len(todo)} done")
    with open(done_path, "w", encoding="utf-8") as f:
        json.dump(sorted(done), f)
    print(f"Processed {len(todo)} resumes in {time.time() - t0:.1f}s -> {out}; database updated -> {db_path}")
    return len(todo)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", choices=["local", "azure"], default="local")
    ap.add_argument("--folder", default="resumes", help="local folder (source=local)")
    ap.add_argument("--container", help="Azure container (source=azure)")
    ap.add_argument("--prefix", default="", help="Azure blob prefix (source=azure)")
    ap.add_argument("--out", default="candidates.csv")
    ap.add_argument("--db", default="candidates.db", help="SQLite database path for parsed candidates")
    ap.add_argument("--workers", type=int, default=8, help="resumes processed at the same time")
    ap.add_argument("--watch", action="store_true", help="keep running and pick up new resumes")
    ap.add_argument("--interval", type=int, default=60, help="seconds between checks in --watch mode")
    ap.add_argument("--force", action="store_true", help="ignore the done-list and reprocess everything")
    ap.add_argument("--dump-text", metavar="DIR", help="also save the extracted text of each resume into DIR (for debugging)")
    ap.add_argument("--ollama-fill", action="store_true",
                     help="ask local Ollama to fill selected blank fields (email/phone are never sent)")
    ap.add_argument("--ollama-model", default=os.environ.get("OLLAMA_MODEL", "qwen3.5:4b"),
                     help="local Ollama model name (default: qwen3.5:4b or OLLAMA_MODEL)")
    a = ap.parse_args()
    global DUMP_DIR
    DUMP_DIR = a.dump_text
    global LLM_FIELDS, LLM_MODEL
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

    src = LocalSource(a.folder) if a.source == "local" else AzureBlobSource(a.container, a.prefix)
    done_path = a.out + ".done.json"
    if os.path.exists(a.out):  # Windows may prevent writes while another program has the file open
        try:
            open(a.out, "a").close()
        except PermissionError:
            sys.exit(f"\nCannot write {a.out}: it is open in another program.\n"
                     f"Close it there, then run this command again.")
    if a.force and os.path.exists(a.out):
        os.remove(a.out)
    done = set() if a.force else load_done(done_path)

    workers = 1 if LLM_FIELDS else a.workers  # keep local Ollama inference sequential
    run_once(src, a.out, workers, done, done_path, a.db)
    while a.watch:
        time.sleep(a.interval)
        run_once(src, a.out, workers, done, done_path, a.db)


if __name__ == "__main__":
    main()
