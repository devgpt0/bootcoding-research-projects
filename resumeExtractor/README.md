# Resume Extractor

## Batch entry point

`run_batch.py` is now the main entry point for the full candidate column set.
It uses the original batch parser, reader, storage, enrichment, and database
modules in `src/`. A local sample can be written with:

The candidate table enforces one non-empty email per candidate, ignoring case
and surrounding whitespace. Rows with an email already present are skipped.
On startup, existing duplicate-email records are reduced to the most recently
updated row (ties are resolved by source file name).

```bash
python run_batch.py --source s3 --no-csv --table try3_resume(#name in which you want to store data in postgrase)
```

Add `--gpt-role` to infer blank roles and `--gpt-profiles` to search for blank
LinkedIn and GitHub profiles. These flags use `llm_inference.py` and require
`OPENAI_API_KEY` in `.env`. GPT only fills blank values and never replaces a
profile or role already parsed from the resume. The batch reader also recovers
PDF and DOCX hyperlink targets hidden behind linked words. The original batch
parser and Ollama option remain available.

For example, to enrich the sample with GPT after adding an OpenAI key:

```bash
python run_batch.py --source local --folder demo_resumes --no-csv --db run_batchresume.db --gpt-role --gpt-profiles --force
```

`--force` reprocesses files already present in the database. Run it without
`--force` when you only want newly added resumes.

For a bounded S3 run, pass the resume key prefix and a file limit. This avoids
processing unrelated `prep/` or `job/` PDFs from the same bucket:

```bash
python run_batch.py --source s3 --prefix applicants/resume/ --limit 40 --no-csv --db resumes3.db
```

The same prefix can be set as `S3_PREFIX` in `.env`.

`resume_extractor.py` remains available for its older database layout, but the
commands below document that older entry point.

A Python command-line tool that reads resumes from a local folder or Amazon S3,
extracts text with `textract`, parses resume details, and saves one row per resume
to a SQLite database.

## Project files

- `resume_extractor.py` handles file extraction, rule-based parsing, S3 downloads,
  and database writes.

The PostgreSQL candidate table enforces a unique, non-empty email address after
trimming whitespace and ignoring case. Rows with an email already in the table
are skipped. On startup, if older rows contain duplicate emails, the most
recently updated row is retained (ties are resolved by source file name).
- `llm_inference.py` contains all GPT integration: prompts, OpenAI API calls,
  optional web search, retries, and response parsing. The extractor calls this
  module when LLM features are enabled.
- `.env.example` is the safe configuration template. Copy it to `.env` and add
  your own keys. The real `.env` is ignored by Git and should never be committed.

## Setup

Use Python 3.10 or newer. From the `resumeExtractor` folder, install dependencies
and create your local environment file:

```bash
python -m pip install -r requirements.txt
cp .env.example .env

# macOS: install the system OCR/rendering tools used for image-based PDF text
brew install poppler tesseract

# Ubuntu/Debian alternative:
# sudo apt-get install poppler-utils tesseract-ocr
```

Open `.env` and add your OpenAI API key to `OPENAI_API_KEY`. The default model is
`gpt-4.1-mini`; change `OPENAI_MODEL` if needed. Profile lookup uses OpenAI's
Responses API web search.

For S3 input, configure AWS credentials with an AWS profile or uncomment and
fill the AWS credential variables in `.env`. Keep all real credentials private.

## Run on local resumes

Put resume files in `demo_resumes/`, then run the parser and save to `resumes.db`:

```bash
python resume_extractor.py --input demo_resumes --database resumes.db
```

To run rule-based extraction without GPT role inference:

```bash
python resume_extractor.py --input demo_resumes --database resumes.db --skip-role-inference
```

To search for missing LinkedIn and GitHub profiles with GPT, add
`--search-profiles`:

```bash
python resume_extractor.py --input demo_resumes --database resumes.db --search-profiles
```

The program attempts GPT role inference when a parsed role is blank unless
`--skip-role-inference` is set. Profile search is always opt-in.

## Run on S3 resumes

Set `S3_BUCKET` and `AWS_DEFAULT_REGION` in `.env`, then run:

```bash
python resume_extractor.py --s3 --database resumes.db
```

To process up to 10 unique applicants and search for missing profiles:

```bash
python resume_extractor.py --s3 --limit 10 --unique-candidates --search-profiles --database resumes.db
```

S3 runs process up to 200 files by default. Use `--limit 0` for all files or
choose another limit. Each file is downloaded to a temporary folder and removed
after extraction. The database records its `s3://bucket/key` source path. This
uses the local `textract` package; it does not call the paid Amazon Textract
service.

Re-running the extractor upserts rows using the source file path as the key.
Files removed from the input folder or S3 are not automatically deleted from the
database.

## Data and privacy

The `resumes` table stores source path, name, phone, email, LinkedIn, GitHub, role,
education, skills, experience, internships, location, projects, certifications,
achievements, and extracted links. Unavailable values are stored as empty
strings; multi-item fields are separated with `; `.

When GPT infers a missing role, it receives only `technical_skills` and project
titles. When `--search-profiles` is enabled, GPT receives the extracted resume
fields to help distinguish people with similar names, except the source file
path, phone number, and email address. Embedded phone numbers and email addresses
are also removed. GPT starts with exact-name searches on LinkedIn and GitHub,
then tries domain-limited searches using distinctive résumé terms such as
projects, education, and work history. It must match the exact name and at least
two career or education details for each proposed profile. A profile URL is saved only if it is a valid
LinkedIn or GitHub profile URL, appears in the API's actual web-search sources,
and has a confidence score of at least `0.85`. GitHub repository URLs are not
treated as person profiles. Uncertain matches remain blank; search coverage
depends on whether a person's public profile is indexed and corroborated.

The parser extracts text and applies patterns and section headings; resume
layouts vary, so check database results against the source resumes. Supported
formats depend on the installed `textract` parsers and any required system
utilities. PDF text is extracted page by page; pages with embedded images (and
pages with very little text) are rendered by Poppler and OCRed by Tesseract. OCR
text supplements the searchable text layer, with likely duplicate lines filtered.
Install the Python packages from `requirements.txt` and the Poppler/Tesseract
system tools for mixed or scanned PDFs. Hyperlink destinations are read from PDF
annotations, DOCX/ODT, Office Open XML, and HTML where available. PDF link support
uses `pypdf`.
