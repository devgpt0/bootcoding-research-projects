# Resume Extractor

This local Python tool reads resume files from `demo_resumes/`, extracts their
text with `textract`, and saves one row per file to `resumes.sqlite3`. Re-running
it updates a file's existing row instead of adding a duplicate.

## Set up

Use Python 3.10 or newer. From this project folder, install the Python dependency:

```bash
python -m pip install -r requirements.txt
```

Put your Gemini key in the project-root `.env` file. The extractor loads it
automatically. When `role` is blank, the
extractor sends only parsed skills, projects, work experience, and internship
experience to Gemini. It does not send the resume file, name, contact details,
or location. The result is saved only when confidence is at least 0.65;
otherwise `role` stays blank. Set `GEMINI_MODEL` to override the default model.

Some file types need system utilities in addition to the Python package. The
`textract` backend reports an error for a file it cannot read; that file is
skipped while other resumes continue processing. Its supported formats depend
on the available parser and system tools.

## Add resumes and run

Copy resume files into `demo_resumes/`, then run:

```bash
python resume_extractor.py
```

The database is created in this folder as `resumes.db`. You can choose a
different input folder or database path:

```bash
python resume_extractor.py --input path/to/resumes --database path/to/resumes.db
```

The `resumes` table contains `file`, `name`, `mobile`, `email`, `linkedin`,
`github`, `role`, `education_duration`, `education_details`, `technical_skills`,
`experience_years`, `experience_details`, `intern_duration`, `intern_months`,
`intern_experience`, `location`, `projects`, `certifications`, and
`achievements`, plus `links` for hyperlink destinations embedded behind text.
The table also includes `role_inference_status` and `role_inference_error` so
Gemini failures can be distinguished from roles that were not found confidently.
Fields that the resume parser cannot identify are saved as empty strings.
Multi item values are joined with `; `.

## Extraction behavior

Text extraction supports the formats available through `textract` and its
installed backends. The field parser uses patterns and resume section headings;
resume layouts vary, so extracted fields should be reviewed against the source.
It leaves unrecognized details blank rather than filling them with guesses.
Hyperlink destinations are read from PDF annotations, DOCX/ODT documents,
Office Open XML files, and HTML. Those targets are saved in the `links` field;
PDF support uses `pypdf`. Links that a file has flattened into an image or
otherwise discarded cannot be recovered as hyperlink destinations.
