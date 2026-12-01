# Resume Extractor

A Python command-line tool that reads resume files from `demo_resumes/`, extracts
text with `textract`, parses resume fields, and stores one row per file in the
SQLite database `resumes.db`.

## Requirements and setup

Use Python 3.10 or newer. Install the dependencies from this project folder:

```bash
python -m pip install -r requirements.txt
```

Copy `.env.example` to `.env` and add your OpenAI API key. GPT handles optional
role inference and web search for public profile lookup:

```dotenv
OPENAI_API_KEY=your-openai-api-key
OPENAI_MODEL=gpt-4.1-mini
OPENAI_FALLBACK_MODEL=
AWS_DEFAULT_REGION=ap-southeast-2
S3_BUCKET=your-s3-bucket-name
S3_PREFIX=optional/folder/prefix/
```

Configure AWS credentials for boto3 using your local AWS profile or environment
variables (`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, and, for temporary
credentials, `AWS_SESSION_TOKEN`). Do not paste secret values into chat or commit
`.env`; it is excluded from Git.

## Add resumes and run

Put resume files in `demo_resumes/`, then run:

```bash
python resume_extractor.py
```

Choose another input folder or database path with:

```bash
python resume_extractor.py --input path/to/resumes --database path/to/resumes.db
```

To read files from the configured S3 bucket and prefix instead, run:

```bash
python resume_extractor.py --s3
```

To look up missing public LinkedIn/GitHub profiles while processing, add
`--search-profiles`. Limit an S3 run to 10 distinct applicants with:

```bash
python resume_extractor.py --s3 --limit 10 --unique-candidates --search-profiles
```

S3 mode processes up to 200 objects by default. Use `--limit 0` to process all
matching objects, or `--limit 50` to process a smaller batch. Objects are
downloaded to a temporary directory one at a time and removed after extraction;
the database stores their `s3://bucket/key` source path. This mode uses the
existing local `textract` package to extract document text after download; it
does not call the paid Amazon Textract service.

The script processes files in the input folder and upserts each result using its
file path as the key. Re-running the command processes the files again and
replaces their existing rows. Files removed from the input folder are not
automatically deleted from the database.

## Extracted fields

The `resumes` table stores:

- File and contact information: `file`, `name`, `mobile`, `email`, `linkedin`,
  `github`, `location`, and `links`.
- Professional information: `role`, `technical_skills`, `experience_years`,
  `experience_details`, `intern_duration`, `intern_months`, and
  `intern_experience`.
- Education and portfolio information: `education_duration`,
  `education_details`, `projects`, `certifications`, and `achievements`.
- Role inference diagnostics: `role_inference_status` and
  `role_inference_error`.

Unknown or unavailable values are stored as empty strings. Multi-item fields are
joined with `; `.

## GPT inference, profile search, and privacy

If the rule-based parser cannot find a role, the tool sends only the parsed
`technical_skills` and project titles to GPT to infer one. It does not send
the original resume file, name, phone, email, social links, location, or work
and internship descriptions. These two fields are still derived from resume
content and are sent to GPT. A role is saved only when the model
returns confidence of at least `0.65`; otherwise the role remains blank.

The LLM integration is isolated in `llm_inference.py`. Configure the model with
`OPENAI_MODEL` (default: `gpt-4.1-mini`). If set, `OPENAI_FALLBACK_MODEL` is
used after retryable role-inference failures. If inference still fails, the
resume is saved and the error is recorded in `role_inference_error`.

Profile lookup is opt-in with `--search-profiles` and uses OpenAI web search.
It sends the extracted resume information to GPT, excluding the source file
path, phone number, and email address. A URL is saved only when it is a valid
profile URL, appears in the API's actual web-search sources, and has confidence
of at least `0.85`. Uncertain profiles remain blank. GPT returns a short match
summary and supporting details for review.

All prompts, provider calls, retries, web-search handling, and response parsing
live in `llm_inference.py`; resume parsing and database code remain in
`resume_extractor.py`.

## File extraction and limitations

`textract` extracts text; the field parser uses patterns and section headings to
map that text into resume fields. Resume layouts vary, so results should be
checked against the source. Supported file types depend on the installed
`textract` parsers and any required system utilities. Files that cannot be read
are reported as skipped while processing continues.

Hyperlink destinations are read from PDF annotations, DOCX/ODT documents, Office
Open XML files, and HTML, where available. PDF link support uses `pypdf`. A URL
flattened into an image or discarded by the source file cannot be recovered as
a hyperlink destination.
