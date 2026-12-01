# Resume Parser (Textract + rules, no LLM)

Upload a resume (PDF / PNG / JPG) to `s3://<bucket>/uploads/` and a JSON file appears in `s3://<bucket>/parsed/`
(and a row in DynamoDB).

```
S3 uploads/  ->  Lambda  ->  Textract (text only)  ->  resume_parser.py (regex + section headings + skills list)  ->  S3 parsed/*.json + DynamoDB
```

## Extracted fields
name, role, email, phone, links (LinkedIn/GitHub), total experience (years), summary, skills, experience (jobs),
projects, certifications, education, achievements, languages.

## How each field is found (no LLM)
| Field | Rule |
|---|---|
| Email / phone | regex over the text (phone must have 10-13 digits, date ranges are rejected) |
| Name | first short, letters-only line at the top that is not contact info or a job title; falls back to the email local-part |
| Role | first top line containing a role word (engineer, developer, analyst...) from `ROLE_WORDS` |
| Sections | heading lines matched against `SECTION_ALIASES` in `skills.py` |
| Experience | "3 years of experience" if stated, otherwise merges date ranges (e.g. `Jun 2021 - Present`) in the Experience section so overlaps are not double counted |
| Skills | dictionary match (`SKILLS`) over the whole resume plus items listed in the Skills section |
| Projects | non-bullet line = title, bullets below = description |
| Certifications | lines in the Certifications section (fallback: lines with known vendors) |

To improve accuracy, edit `src/skills.py`: add skills, role words and heading names.

## Test locally (no AWS needed)
```
python tests/run_local.py tests/sample_resume.txt
```
To test with real Textract output, save the text of a resume into a .txt file and pass its path.

Command:
cd "Downloads/resume-parser-lambda (1)"



## Deploy
```
sam build
sam deploy --guided      # give a unique BucketName
```
Then: `aws s3 cp my_resume.pdf s3://<bucket>/uploads/`

## Notes
- Textract does not read DOCX. Convert to PDF first.
- Textract needs to be available in your region (e.g. ap-south-1 supports it).
- Two-column resumes can mix the reading order; the parser copes with common cases but heading detection is the weak spot.
- `OUTPUT_PREFIX` (parsed/) is outside `uploads/`, so the Lambda never triggers itself.

## CSV output (batch mode)
Resumes are read from a source and written to a CSV and a local SQLite database (`candidates.db`) by default. Each resume is stored in the `candidates` table, keyed by its filename; processing the same file again updates its row. Use `--db path/to/file.db` to choose another database path.

Testing - local folder (put .pdf/.png/.jpg/.txt files in `resumes/`; .txt needs no AWS at all):
```
python run_batch.py --source local --folder resumes --out candidates.csv
```

The same run also stores each parsed candidate in `candidates.db`; SQLite is the candidate data store and CSV is an optional flat export:
```
python run_batch.py --source local --folder resumes --out candidates.csv --db candidates.db
```

### Optional local LLM enrichment

Install and start Ollama, then download a local model once:
```
ollama pull qwen3.5:4b
```
To process resumes and ask which blank fields Qwen may fill:
```
python run_batch.py --source local --folder resumes --out candidates_qwen.csv --db candidates.db --ollama-fill --force --workers 1
```
Enter comma-separated database column names at the prompt (or `all`). Qwen fills selected blank fields only and preserves existing values. For the `role` field, Qwen is instructed to return a specific job title or designation rather than a summary. Email and phone columns are protected and email/phone text is redacted before the local Ollama request. Use `--ollama-model MODEL` or `OLLAMA_MODEL` to choose another installed local model. Ollama must be running at `http://localhost:11434` (override with `OLLAMA_BASE_URL`).

You can inspect the database with a SQLite viewer such as DB Browser for SQLite, or connect to a **PostgreSQL** server on `localhost` in **DBeaver 26.3.0**. The table is named `candidates` and includes the extracted fields plus `updated_at`.

### Connecting to PostgreSQL (DBeaver on localhost or AWS RDS)
1. Set `PGHOST`, `PGPORT=5432`, `PGDATABASE`, `PGUSER`, `PGPASSWORD`, and optional `PGSSLMODE=require` / `DB_TABLE=parsed_resumes` in `resume_parser/.env` (or pass `--db-url` / `--table`).
2. Run `run_batch.py` directly into PostgreSQL without writing local CSV files using `--no-csv`:
```
.\.venv\Scripts\python.exe run_batch.py --source s3 --no-csv
```
3. In **DBeaver 26.3.0**, connect to **PostgreSQL** with the same host, port `5432`, database, username, and password, and refresh your table under `Databases -> <your_db> -> Schemas -> public -> Tables`.

Production - resumes in AWS S3:
1. Fill in `resume_parser/.env` (see `resume_parser/.env.example`) with `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION`, and `S3_BUCKET`.
2. Run using the virtual environment:
```
.\.venv\Scripts\python.exe run_batch.py --source s3 --out candidates.csv
```
You can also override `.env` via CLI flags:
```
.\.venv\Scripts\python.exe run_batch.py --source s3 --bucket my-bucket --out candidates.csv
```

Production - resumes in Azure Blob Storage:
```
pip install azure-storage-blob
set AZURE_STORAGE_CONNECTION_STRING=...        (export on Linux/Mac)
python run_batch.py --source azure --container resumes --prefix inbox/ --out candidates.csv
```
PDF/image files still go to AWS Textract (needs AWS credentials). For multi-page PDFs also `pip install pypdf`.

## Education columns

Education is available in readable stage-specific columns, one set per candidate:

- `primary_qualification`, `primary_institution`, `primary_score`, `primary_year` (Class 10 / SSC)
- `intermediate_qualification`, `intermediate_institution`, `intermediate_score`, `intermediate_year` (Class 12 / HSC)
- `higher_qualification`, `higher_institution`, `higher_score`, `higher_year` (college / university)

`score` preserves the resume's printed value; it may be a percentage, CGPA, or another grade. These named stage fields replace the generic `edu1_*` columns in the database and CSV. The JSON output still contains an `education` list of `{degree, college, start, end, grade}`.

## Education is read only from the Education heading
The parser looks for an Education heading (Education, Education Details, Academic Details, Educational Background, Qualifications...)
and reads only the lines under it, up to the next heading. Colleges, degrees or dates mentioned in the summary, projects, strengths
or anywhere else are ignored. If no Education heading exists, the education columns stay blank and the `notes` column says
"Education heading not found" instead of guessing. Add more heading names in `SECTION_ALIASES["education"]` in `src/skills.py`.

## Text extraction now uses the Python `textract` library (no AWS Textract)
`src/text_reader.py` reads PDF, DOCX, DOC, RTF, ODT and images locally with the `textract` package (with pure-Python fallbacks using `pypdf` and `python-docx` when `textract` is not installed); scanned PDFs are retried with OCR.
No cloud account is needed for reading, and DOCX now works.

Install:
```
pip install textract
```
- System tools it relies on: `poppler-utils` (pdftotext), `tesseract-ocr`, and `antiword` (only for .doc).
  Ubuntu: `sudo apt install poppler-utils tesseract-ocr antiword`. Windows: install Poppler and Tesseract and add them to PATH.
- The `textract` package is old and its install can fail on new pip / Python versions. If it does, try `pip install "pip<24.1"` first,
  or use a maintained fork such as `textract-py3`. Check which works on your Python version.
- `lambda_function.py` and `template.yaml` are the earlier AWS version and still use AWS Textract. They are not used by `run_batch.py`.
  Running the python `textract` library inside Lambda needs a container image with the system tools above.

## Automatic / bulk mode
```
python run_batch.py --folder resumes --out candidates.csv --workers 8          # process everything once
python run_batch.py --folder resumes --out candidates.csv --workers 8 --watch  # keep running, pick up new resumes every 60 s
```
- Several resumes are processed at the same time (`--workers`).
- Finished files are remembered in `candidates.csv.done.json` and skipped next time; new rows are appended to the CSV. `--force` redoes everything.
- PostgreSQL/SQLite rows also store a SHA-256 hash of normalized extracted text. Repeated resume contents are skipped even when uploaded with a different S3 key; reprocessing the same key updates its existing row. Existing rows get hashes only when reprocessed, and prior duplicate rows are not automatically deleted.
- A bad file never stops the run; it gets a row with the reason in the `error` column.
- Speed: the parser itself handled 600 text resumes in about 2 seconds. Real time is dominated by `textract` reading the files
  (text PDFs/DOCX: fast; scanned PDFs/images go through OCR: slow). Measure on your own files.
