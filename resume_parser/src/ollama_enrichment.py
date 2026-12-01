"""Optional local Ollama enrichment for blank, user-selected resume fields."""
import json
import os
import re
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


EMAIL_RE = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")
PHONE_RE = re.compile(r"(?<!\d)(?:\+?\d{1,3}[\s\-.]?)?(?:\(?\d{2,5}\)?[\s\-.]?){1,3}\d{3,5}(?!\d)")
PROFILE_URL_RE = re.compile(r"(?:https?://)?(?:www\.)?(?:linkedin\.com|github\.com)/[^\s|,;]+", re.I)

# Deliberately excludes direct identifiers and resume filenames from model input/output.
ENRICHABLE_FIELDS = {
    "summary", "role", "education_duration", "technical_skills", "experience_years",
    "experience_details", "intern_duration", "intern_months", "intern_experience",
    "location", "projects", "certifications", "achievements", "languages",
}


def redact_contact_details(text):
    """Remove email, phone-like values, and profile links before model use."""
    text = EMAIL_RE.sub("[REDACTED_EMAIL]", text)
    text = PROFILE_URL_RE.sub("[REDACTED_PROFILE_LINK]", text)

    def replace_phone(match):
        value = match.group(0)
        digits = re.sub(r"\D", "", value)
        if 10 <= len(digits) <= 13 and not re.fullmatch(r"(19|20)\d{2}\D*(19|20)\d{2}", value):
            return "[REDACTED_PHONE]"
        return value

    return PHONE_RE.sub(replace_phone, text)


def enrich_empty_fields(text, row, fields, model="qwen3.5:4b", base_url=None):
    """Ask local Ollama for selected blank fields and return only validated non-empty values."""
    requested = [field for field in fields if field in ENRICHABLE_FIELDS and _is_blank(row.get(field))]
    if not requested:
        return {}

    properties = {
        field: ({"type": ["number", "null"]} if field in {"experience_years", "intern_months"}
                else {"type": "string"})
        for field in requested
    }
    schema = {"type": "object", "properties": properties, "required": requested, "additionalProperties": False}
    system_prompt = (
        "Extract only facts explicitly present in the resume. Do not guess or infer. "
        "For unavailable values return an empty string, or null for numeric fields. "
        "Return only the requested JSON object. The text contains redacted contact details. "
    )
    if "role" in requested:
        system_prompt += (
            " For role, return a specific job title or designation stated in the resume, "
            "preferably from the header or most recent work experience. Do not return a summary, "
            "degree, skill area, or generic description as a role."
        )

    payload = {
        "model": model,
        "stream": False,
        "think": False,
        "format": schema,
        "options": {"temperature": 0},
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": (
                "Fill these blank database columns only: " + ", ".join(requested) +
                "\n\nResume text:\n" + redact_contact_details(text)
            )},
        ],
    }
    endpoint = (base_url or os.environ.get("OLLAMA_BASE_URL", "http://localhost:11434")).rstrip("/")
    request = Request(endpoint + "/api/chat", data=json.dumps(payload).encode("utf-8"),
                      headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urlopen(request, timeout=180) as response:
            result = json.loads(response.read().decode("utf-8"))
    except (HTTPError, URLError, TimeoutError, OSError) as exc:
        raise RuntimeError(f"Could not reach Ollama at {endpoint}: {exc}") from exc

    content = result.get("message", {}).get("content", "")
    try:
        values = json.loads(content)
    except (TypeError, json.JSONDecodeError) as exc:
        raise RuntimeError("Ollama did not return valid JSON") from exc

    updated = {}
    for field in requested:
        value = values.get(field)
        if _is_blank(value):
            continue
        if field in {"experience_years", "intern_months"}:
            try:
                updated[field] = float(value)
            except (TypeError, ValueError):
                continue
        elif isinstance(value, (str, int, float)):
            updated[field] = str(value).strip()
    return updated


def _is_blank(value):
    return value is None or (isinstance(value, str) and not value.strip())
