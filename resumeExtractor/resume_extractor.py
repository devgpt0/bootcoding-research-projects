#!/usr/bin/env python3
"""Extract resume text with textract, parse common resume fields, and save to SQLite."""

from __future__ import annotations

import argparse
import html.parser
import re
import sqlite3
import sys
import os
import tempfile
import zipfile
from datetime import date
from pathlib import Path
from typing import Iterable
from xml.etree import ElementTree

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    # Environment variables can still be set by the shell if python-dotenv is absent.
    pass

from llm_inference import (
    find_missing_social_profiles_with_retry,
    infer_role_with_retry,
)

try:
    import textract
except ImportError:  # Give a useful message if the dependency has not been installed.
    textract = None


DATABASE_COLUMNS = (
    "file", "name", "mobile", "email", "linkedin", "github", "role",
    "education_duration", "education_details", "technical_skills", "experience_years",
    "experience_details", "intern_duration", "intern_months",
    "intern_experience", "location", "projects", "certifications",
    "achievements", "links", "role_inference_status", "role_inference_error",
)

SECTION_NAMES = {
    "education": {"education", "academic background", "academic qualifications", "qualifications", "educational background"},
    "skills": {"skills", "technical skills", "technical summary", "core competencies", "areas of expertise"},
    "experience": {"experience", "work experience", "professional experience", "employment history", "work history", "career history"},
    "internship": {"internship", "internships", "internship experience", "internships trainings", "internship training", "training experience"},
    "projects": {"projects", "personal projects", "academic projects", "key projects", "project experience"},
    "certifications": {"certifications", "certificates", "licenses and certifications"},
    "achievements": {"achievements", "awards", "honors", "accomplishments"},
}
DATE_TOKEN = r"(?:(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+)?(?:19|20)\d{2}"
DATE_RANGE_RE = re.compile(rf"({DATE_TOKEN})\s*(?:-|–|—|to|through)\s*({DATE_TOKEN}|present|current|now)", re.I)
YEAR_RE = re.compile(r"\b(?:19|20)\d{2}\b")
PHONE_RE = re.compile(r"(?<!\w)(?:\+?\d[\d().\s-]{7,}\d)(?!\w)")
EMAIL_RE = re.compile(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", re.I)


def clean(value: str) -> str:
    return re.sub(r"\s+", " ", value).strip(" \t|:-•*·")


def format_phone(value: str) -> str:
    """Keep a phone number readable while removing surrounding punctuation."""
    return clean(value).strip(".,;:")


def _heading(line: str) -> str | None:
    candidate = clean(line).lower().rstrip(":")
    candidate = re.sub(r"[^a-z0-9]+", " ", candidate).strip()
    for section, names in SECTION_NAMES.items():
        normalized = {re.sub(r"[^a-z0-9]+", " ", name).strip() for name in names}
        if candidate in normalized:
            return section
    return None


def split_sections(text: str) -> dict[str, list[str]]:
    sections: dict[str, list[str]] = {key: [] for key in SECTION_NAMES}
    active: set[str] = set()
    for raw in text.splitlines():
        line = clean(raw)
        if not line:
            continue
        title = _heading(line)
        if title:
            active = {title}
        elif re.match(r"^(certifications?\s*(?:&|and|/)\s*achievements?|achievements?\s*(?:&|and|/)\s*certifications?)\s*:?$", line, re.I):
            active = {"certifications", "achievements"}
        elif re.match(r"^(summary|profile|profile summary|career objectives?|objective|contact(?: information)?|about me|languages?|publications?|volunteer(?: experience)?|interests?(?: and hobbies)?)\s*:?$", line, re.I):
            active = set()
        elif active:
            for section in active:
                sections[section].append(line)
    return sections


def _first_match(pattern: re.Pattern[str], text: str, group: int = 0) -> str:
    match = pattern.search(text)
    return clean(match.group(group)) if match else ""


def _date_year(value: str) -> int | None:
    match = YEAR_RE.search(value)
    return int(match.group()) if match else None


def duration_ranges(lines: Iterable[str]) -> list[str]:
    ranges = []
    for line in lines:
        match = DATE_RANGE_RE.search(line)
        if match:
            ranges.append(f"{clean(match.group(1))} - {clean(match.group(2))}")
    return list(dict.fromkeys(ranges))


def education_dates(lines: Iterable[str], full_text: str = "") -> list[str]:
    """Capture ranges and standalone education years such as 'Expected 2027'."""
    dates: list[str] = []
    for line in lines:
        match = DATE_RANGE_RE.search(line)
        if match:
            dates.append(f"{clean(match.group(1))} - {clean(match.group(2))}")
            continue
        status_year = re.search(r"\b(expected|anticipated|graduated|completed|presently pursuing|current)\s+(?:(?:in|since)\s+)?((?:19|20)\d{2})\b", line, re.I)
        if status_year:
            dates.append(f"{status_year.group(1).title()} {status_year.group(2)}")
            continue
        years = YEAR_RE.findall(line)
        if years:
            dates.extend(years)
    # Some two-column PDFs place education dates after later sections in reading order.
    # If the Education block has no dates, accept standalone year lines from the remainder.
    if not dates and full_text:
        all_lines = [clean(line) for line in full_text.splitlines()]
        education_index = next((i for i, line in enumerate(all_lines) if _heading(line) == "education"), -1)
        if education_index >= 0:
            for line in all_lines[education_index + 1:]:
                if re.fullmatch(r"(?:19|20)\d{2}", line):
                    dates.append(line)
    return list(dict.fromkeys(dates))


def total_experience_years(lines: Iterable[str]) -> str:
    """Estimate duration from explicit date ranges, without guessing from job titles."""
    total_months = 0
    found = False
    this_year = date.today().year
    for line in lines:
        match = DATE_RANGE_RE.search(line)
        if not match:
            continue
        start = _date_year(match.group(1))
        end_text = match.group(2)
        end = this_year if end_text.lower() in {"present", "current", "now"} else _date_year(end_text)
        if start and end and end >= start:
            total_months += (end - start) * 12 + 1
            found = True
    if not found:
        explicit = re.search(r"\b(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)\s+(?:of\s+)?experience\b", " ".join(lines), re.I)
        return explicit.group(1) if explicit else ""
    return f"{total_months / 12:.1f}".rstrip("0").rstrip(".")


def _name_from_text(lines: list[str], full_text: str) -> str:
    explicit = re.search(r"(?im)^\s*(?:name)\s*:\s*(.+?)\s*$", full_text)
    if explicit:
        return clean(explicit.group(1))
    for raw in lines[:12]:
        line = clean(raw)
        low = line.lower()
        if not line or len(line) > 60 or EMAIL_RE.search(line) or PHONE_RE.search(line):
            continue
        if any(word in low for word in ("resume", "curriculum vitae", "linkedin", "github", "@", "http", "profile", "objective", "embedded link", "destinations", "contact", "education")):
            continue
        if re.search(r"\d", line) or _heading(line):
            continue
        words = re.findall(r"[A-Za-z][A-Za-z'.-]*", line)
        if 2 <= len(words) <= 5 and not line.endswith((".", ",", ";")):
            return line
    return ""


def _role_from_text(lines: list[str], full_text: str) -> str:
    explicit = re.search(r"(?im)^\s*(?:target\s+)?(?:role|position|title)\s*:\s*(.+?)\s*$", full_text)
    if explicit:
        return clean(explicit.group(1))
    # Prefer an explicit career objective/summary sentence when it names a target role.
    summary_match = re.search(r"(?is)(?:career\s+objectives?|profile\s+summary|summary|profile)\s*[:\n]+(.{0,700})", full_text)
    if summary_match:
        summary = re.split(r"\n\s*\n|\n\s*(?:technical skills|skills|education|experience|projects)\s*\n", summary_match.group(1), maxsplit=1, flags=re.I)[0]
        role_match = re.search(r"\b((?:entry[- ]level\s+|junior\s+|senior\s+)?(?:python\s+|software\s+|backend\s+|front[- ]end\s+|full[- ]stack\s+|data\s+|machine learning\s+|AI\s+)?(?:developer|engineer|analyst|designer|scientist|consultant|manager|intern))\b", summary, re.I)
        if role_match:
            return clean(role_match.group(1))
    # Role titles often appear in an experience heading instead of the resume header.
    title_pattern = re.compile(
        r"\b((?:(?:freelance|junior|senior|entry[- ]level|python|software|backend|front[- ]end|full[- ]stack|data|machine learning|AI)\s+){0,3}"
        r"(?:developer|engineer|analyst|designer|manager|consultant|scientist|intern|architect|specialist|administrator|researcher))\b",
        re.I,
    )
    for raw in lines:
        line = clean(raw)
        if not line or len(line) > 180 or EMAIL_RE.search(line) or PHONE_RE.search(line):
            continue
        title = title_pattern.search(line)
        if title:
            if not _heading(line):
                return clean(title.group(1))
    return ""


PROJECT_ACTION_RE = re.compile(
    r"\b(developed|built|implemented|created|designed|integrated|adapted|worked|used|engineered|trained|deployed|led|contributed|configured|managed|generated|retrieved|achieved|enabled|delivered)\b",
    re.I,
)


def project_titles(lines: Iterable[str]) -> list[str]:
    """Prefer short project heading lines; discard descriptive bullet sentences."""
    titles: list[str] = []
    for line in lines:
        candidate = clean(line)
        candidate = re.sub(r"^(?:\d+[.)]\s*)", "", candidate)
        candidate = re.split(r"\s+(?:\||—|–)\s+", candidate, maxsplit=1)[0]
        candidate = re.split(r"\s+:\s+", candidate, maxsplit=1)[0]
        candidate = clean(candidate)
        if not candidate or len(candidate) > 110 or PROJECT_ACTION_RE.search(candidate):
            continue
        if candidate.lower() in {"live", "github", "github link", "project", "project details", "details"}:
            continue
        if candidate.endswith((".", ",", ";")):
            continue
        titles.append(candidate)
    return list(dict.fromkeys(titles))


def parse_resume(text: str, file_name: str) -> dict[str, str]:
    body = text.split("\n\nEmbedded link destinations:\n", 1)[0]
    lines = [clean(line) for line in body.splitlines() if clean(line)]
    sections = split_sections(body)
    phone_match = PHONE_RE.search(body)
    email = _first_match(EMAIL_RE, body)
    linkedin = _first_match(re.compile(r"(?:https?://)?(?:www\.)?linkedin\.com/[^\s|,)]+", re.I), text)
    github = _first_match(re.compile(r"(?:https?://)?(?:www\.)?github\.com/[^\s|,)]+", re.I), text)
    found_links = re.findall(r"(?:https?://|www\.|mailto:)[^\s<>\]\[(){}\"']+", text, re.I)
    found_links = [link.rstrip(".,;:") for link in found_links]
    location = _first_match(re.compile(r"(?im)^\s*(?:location|address|based in)\s*:\s*(.+?)\s*$"), body, 1)
    if not location:
        # Common city, state/country line directly below a candidate's name.
        for line in lines[:8]:
            if re.search(r",\s*[A-Za-z][A-Za-z .'-]+$", line) and not EMAIL_RE.search(line) and not PHONE_RE.search(line):
                location = line
                break

    exp_lines = sections["experience"]
    intern_lines = sections["internship"]
    edu_lines = sections["education"]
    skills = [clean(re.sub(r"^[•*\-–]+\s*", "", line)) for line in sections["skills"]]
    skills = [item for item in skills if item]
    project_names = project_titles(sections["projects"])

    internship_months = ""
    month_match = re.search(r"\b(\d+)\s*(months?|mos?)\b", " ".join(intern_lines), re.I)
    year_match = re.search(r"\b(\d+(?:\.\d+)?)\s*(years?|yrs?)\b", " ".join(intern_lines), re.I)
    if month_match:
        internship_months = month_match.group(1)
    elif year_match:
        internship_months = str(round(float(year_match.group(1)) * 12))
    elif duration_ranges(intern_lines):
        duration = duration_ranges(intern_lines)[0]
        span = DATE_RANGE_RE.search(duration)
        if span:
            start, end = _date_year(span.group(1)), _date_year(span.group(2))
            if start and end:
                internship_months = str(max(0, (end - start) * 12))

    parsed_role = _role_from_text(lines, body)
    return {
        "file": file_name,
        "name": _name_from_text(lines, body),
        "mobile": format_phone(phone_match.group()) if phone_match else "",
        "email": email,
        "linkedin": linkedin,
        "github": github,
        "role": parsed_role,
        "education_duration": "; ".join(education_dates(edu_lines, body)),
        "education_details": "; ".join(edu_lines),
        "technical_skills": "; ".join(skills),
        "experience_years": total_experience_years(exp_lines),
        "experience_details": "; ".join(exp_lines),
        "intern_duration": "; ".join(duration_ranges(intern_lines)),
        "intern_months": internship_months,
        "intern_experience": "; ".join(intern_lines),
        "location": location,
        "projects": "; ".join(dict.fromkeys(project_names)),
        "certifications": "; ".join(sections["certifications"]),
        "achievements": "; ".join(sections["achievements"]),
        "links": "; ".join(dict.fromkeys(found_links)),
        "role_inference_status": "not_needed" if parsed_role else "pending",
        "role_inference_error": "",
    }


class _HrefParser(html.parser.HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.links: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        for key, value in attrs:
            if key.lower() == "href" and value and value.startswith(("http://", "https://", "mailto:")):
                self.links.append(value)


def embedded_links(path: Path) -> list[str]:
    """Read link targets that may be hidden behind labels in the source file."""
    suffix = path.suffix.lower()
    links: list[str] = []
    try:
        if suffix == ".pdf":
            from pypdf import PdfReader

            reader = PdfReader(str(path))
            for page in reader.pages:
                for annotation_ref in page.get("/Annots", []):
                    annotation = annotation_ref.get_object()
                    action = annotation.get("/A")
                    if action and action.get("/URI"):
                        links.append(str(action["/URI"]))
        elif suffix in {".docx", ".pptx", ".xlsx", ".odt"}:
            with zipfile.ZipFile(path) as archive:
                if suffix == ".docx":
                    rels_path = "word/_rels/document.xml.rels"
                    document_path = "word/document.xml"
                    rels = ElementTree.fromstring(archive.read(rels_path))
                    targets = {
                        rel.attrib["Id"]: rel.attrib["Target"]
                        for rel in rels
                        if rel.attrib.get("TargetMode") == "External"
                        and rel.attrib.get("Type", "").endswith("/hyperlink")
                    }
                    document = ElementTree.fromstring(archive.read(document_path))
                    ns = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
                          "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships"}
                    for hyperlink in document.findall(".//w:hyperlink", ns):
                        target = targets.get(hyperlink.attrib.get(f"{{{ns['r']}}}id", ""))
                        if target:
                            label = "".join(node.text or "" for node in hyperlink.findall(".//w:t", ns)).strip()
                            links.append(f"{label}: {target}" if label else target)
                elif suffix == ".odt":
                    root = ElementTree.fromstring(archive.read("content.xml"))
                    href_key = "{http://www.w3.org/1999/xlink}href"
                    for node in root.iter():
                        target = node.attrib.get(href_key)
                        if target:
                            label = "".join(node.itertext()).strip()
                            links.append(f"{label}: {target}" if label else target)
                else:
                    # Office Open XML relationship parts retain external hyperlink targets.
                    for name in archive.namelist():
                        if not name.endswith(".rels"):
                            continue
                        rels = ElementTree.fromstring(archive.read(name))
                        for rel in rels:
                            if (rel.attrib.get("TargetMode") == "External"
                                    and rel.attrib.get("Type", "").endswith("/hyperlink")):
                                links.append(rel.attrib["Target"])
        elif suffix in {".html", ".htm", ".xhtml"}:
            parser = _HrefParser()
            parser.feed(path.read_text(encoding="utf-8", errors="replace"))
            links.extend(parser.links)
    except ImportError as exc:
        if suffix == ".pdf":
            raise RuntimeError("PDF hyperlink reading needs pypdf. Install requirements with: python -m pip install -r requirements.txt") from exc
    except Exception:
        # Link metadata is optional; still process text if this file has malformed metadata.
        pass
    return list(dict.fromkeys(links))


def extract_text(path: Path) -> str:
    if textract is None:
        raise RuntimeError("Missing dependency. Install requirements with: python -m pip install -r requirements.txt")
    try:
        data = textract.process(str(path))
        text = data.decode("utf-8", errors="replace") if isinstance(data, bytes) else str(data)
        links = embedded_links(path)
        if links:
            text += "\n\nEmbedded link destinations:\n" + "\n".join(links)
        return text
    except Exception as exc:
        raise RuntimeError(f"Could not extract text from {path.name}: {exc}") from exc


def initialize_database(db_path: Path) -> None:
    with sqlite3.connect(db_path) as connection:
        column_sql = ",\n            ".join(f'"{column}" TEXT NOT NULL DEFAULT \'\'' for column in DATABASE_COLUMNS)
        connection.execute(f"CREATE TABLE IF NOT EXISTS resumes ({column_sql}, UNIQUE(file))")
        existing = {row[1] for row in connection.execute("PRAGMA table_info(resumes)")}
        for column in DATABASE_COLUMNS:
            if column not in existing:
                connection.execute(f'ALTER TABLE resumes ADD COLUMN "{column}" TEXT NOT NULL DEFAULT \'\'')


def save_resume(db_path: Path, record: dict[str, str]) -> None:
    columns = ", ".join(f'"{column}"' for column in DATABASE_COLUMNS)
    placeholders = ", ".join("?" for _ in DATABASE_COLUMNS)
    updates = ", ".join(f'"{column}" = excluded."{column}"' for column in DATABASE_COLUMNS if column != "file")
    values = [record.get(column, "") or "" for column in DATABASE_COLUMNS]
    with sqlite3.connect(db_path) as connection:
        connection.execute(
            f"INSERT INTO resumes ({columns}) VALUES ({placeholders}) "
            f"ON CONFLICT(file) DO UPDATE SET {updates}",
            values,
        )



def supported_files(folder: Path) -> list[Path]:
    ignored = {".md"}
    return sorted(path for path in folder.iterdir() if path.is_file() and path.suffix.lower() not in ignored and not path.name.startswith("."))


def s3_resume_keys(s3_client, bucket: str, prefix: str) -> list[str]:
    """List candidate files in S3; boto3 handles pagination for large prefixes."""
    paginator = s3_client.get_paginator("list_objects_v2")
    keys = []
    for page in paginator.paginate(Bucket=bucket, Prefix=prefix):
        for item in page.get("Contents", []):
            key = item["Key"]
            if key.endswith("/") or Path(key).name.startswith(".") or Path(key).suffix.lower() == ".md":
                continue
            keys.append(key)
    return sorted(keys)


def unique_s3_candidate_keys(keys: Iterable[str]) -> list[str]:
    """Choose one resume object per applicant ID when keys use the S3 applicant layout."""
    selected: dict[str, str] = {}
    for key in keys:
        parts = key.strip("/").split("/")
        try:
            marker = parts.index("applicants")
            candidate_id = parts[marker + 2] if parts[marker + 1] == "resume" else ""
        except (ValueError, IndexError):
            candidate_id = ""
        # For other bucket layouts, treat each object as its own candidate.
        group = candidate_id or key
        selected.setdefault(group, key)
    return list(selected.values())


def main() -> int:
    parser = argparse.ArgumentParser(description="Extract resume fields from files in a folder into SQLite.")
    parser.add_argument("--input", type=Path, default=Path("demo_resumes"), help="Folder containing resume files (default: demo_resumes)")
    parser.add_argument("--database", type=Path, default=Path("resumes.db"), help="SQLite output path (default: resumes.db)")
    parser.add_argument("--role-model", default=os.environ.get("OPENAI_MODEL", "gpt-4.1-mini"), help="OpenAI model used only when role is blank")
    parser.add_argument("--fallback-role-model", default=os.environ.get("OPENAI_FALLBACK_MODEL", ""), help="Optional fallback OpenAI model for transient failures")
    parser.add_argument("--s3", action="store_true", help="Read resumes from the S3 bucket configured in .env")
    parser.add_argument("--s3-bucket", default=os.environ.get("S3_BUCKET", ""), help="S3 bucket (defaults to S3_BUCKET in .env)")
    parser.add_argument("--s3-prefix", default=os.environ.get("S3_PREFIX", ""), help="S3 key prefix/folder (defaults to S3_PREFIX in .env)")
    parser.add_argument("--s3-key", action="append", default=[], help="Process one exact S3 object key; may be repeated")
    parser.add_argument("--aws-region", default=os.environ.get("AWS_DEFAULT_REGION", ""), help="AWS region (defaults to AWS_DEFAULT_REGION in .env)")
    parser.add_argument("--limit", type=int, default=200, help="Maximum S3 files to process (default: 200; use 0 for all)")
    parser.add_argument("--search-profiles", action="store_true", help="Search for missing public LinkedIn/GitHub profiles using OpenAI web search")
    parser.add_argument("--skip-role-inference", action="store_true", help="Do not infer missing role fields with OpenAI")
    parser.add_argument("--unique-candidates", action="store_true", help="For S3 applicant folders, process one resume file per applicant ID")
    args = parser.parse_args()

    if not args.s3 and not args.input.is_dir():
        print(f"Input folder does not exist: {args.input}", file=sys.stderr)
        return 2
    s3_client = None
    if args.s3:
        if not args.s3_bucket:
            print("Set S3_BUCKET in .env or pass --s3-bucket.", file=sys.stderr)
            return 2
        try:
            import boto3
            session = boto3.Session(region_name=args.aws_region or None)
            if session.get_credentials() is None:
                raise RuntimeError("No AWS credentials found. Configure an AWS profile or set AWS_ACCESS_KEY_ID/AWS_SECRET_ACCESS_KEY locally.")
            s3_client = session.client("s3")
            files = list(dict.fromkeys(args.s3_key)) if args.s3_key else s3_resume_keys(s3_client, args.s3_bucket, args.s3_prefix)
            if args.unique_candidates:
                files = unique_s3_candidate_keys(files)
            if args.limit > 0:
                files = files[:args.limit]
        except Exception as exc:
            print(f"Could not list S3 resumes: {exc}", file=sys.stderr)
            return 2
    else:
        files = supported_files(args.input)
    if not files:
        source = f"s3://{args.s3_bucket}/{args.s3_prefix}" if args.s3 else str(args.input)
        print(f"No resume files found in {source}.")
        return 0
    initialize_database(args.database)
    failed = 0
    profile_search_blocked = False
    for path in files:
        try:
            if args.s3:
                with tempfile.TemporaryDirectory(prefix="resume_extractor_") as temp_dir:
                    local_path = Path(temp_dir) / ("resume" + Path(path).suffix)
                    s3_client.download_file(args.s3_bucket, path, str(local_path))
                    record = parse_resume(extract_text(local_path), f"s3://{args.s3_bucket}/{path}")
            else:
                record = parse_resume(extract_text(path), str(path))
            if args.search_profiles and not profile_search_blocked:
                try:
                    profiles = find_missing_social_profiles_with_retry(record, args.role_model)
                    record["linkedin"] = str(profiles.get("linkedin", ""))
                    record["github"] = str(profiles.get("github", ""))
                    found = [key for key in ("linkedin", "github") if record[key]]
                    print(f"Profile search for {record['file']}: {', '.join(found) if found else 'no high-confidence profiles found'}")
                except RuntimeError as exc:
                    print(f"Profile search failed for {record['file']}: {exc}", file=sys.stderr)
                    message = str(exc).lower()
                    if any(marker in message for marker in ("429", "rate limit", "resource_exhausted", "403 permission_denied", "timed out", "timeout")):
                        profile_search_blocked = True
                        print("Profile search provider is unavailable; skipping further searches for this run.", file=sys.stderr)
            if not args.skip_role_inference and not record["role"]:
                try:
                    record["role"] = infer_role_with_retry(record, args.role_model, args.fallback_role_model)
                    record["role_inference_status"] = "inferred" if record["role"] else "low_confidence"
                except RuntimeError as exc:
                    record["role_inference_status"] = "failed"
                    record["role_inference_error"] = str(exc)
                    print(f"Role left blank for {record['file']}: {exc}", file=sys.stderr)
            save_resume(args.database, record)
            print(f"Saved: {record['file']}")
        except Exception as exc:
            failed += 1
            print(f"Skipped: {path} ({exc})", file=sys.stderr)
    print(f"Done. Database: {args.database}. Found: {len(files)}; processed: {len(files) - failed}; skipped: {failed}.")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
