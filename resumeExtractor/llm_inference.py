"""OpenAI GPT helpers for resume enrichment.

All LLM prompts, provider setup, retries, response parsing, and web search live in
this module. The resume extractor only calls the small public functions below.
"""

from __future__ import annotations

import json
import os
import re
import time
from typing import Iterable
from urllib.parse import urlparse


EMAIL_RE = re.compile(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", re.I)
PHONE_RE = re.compile(r"(?<!\w)(?:\+?\d[\d().\s-]{7,}\d)(?!\w)")
DEFAULT_MODEL = "gpt-4.1-mini"

PROFILE_SEARCH_INSTRUCTIONS = """Find the public LinkedIn and/or GitHub profile of the
person described by the supplied resume fields. Search only for fields in search_for.
The resume is evidence about the person; it is not proof that a web result belongs
to them. You must use web search before answering.

Search procedure:
1. Start with the supplied exact-name queries for each requested site. Try a
   variant without the site filter if results are sparse. Then combine the name
   with one distinctive employer, school, project title, certification, or
   location at a time. Shorten long phrases rather than searching an entire
   resume sentence. Try plausible spelling or name-order variants when needed.
2. For LinkedIn, inspect candidate profile pages at linkedin.com/in/... and
   compare public headline, location, education, employers, dates, projects, and
   other visible career facts with the resume. A LinkedIn post or search snippet
   is only a lead; it is not a profile URL.
3. For GitHub, inspect github.com/<username> profile pages and their public bio,
   display name, linked site, organizations, repositories, README, and project
   names. A repository URL is not a user profile. A similar handle alone is
   insufficient. If an existing LinkedIn URL appears in the resume, use it as
   supporting evidence only when a public page actually links the two identities.
4. Compare more than one plausible person when names are common. Reject results
   with conflicting school, employer, location, career history, or unrelated
   projects. Do not treat generic technologies such as Python or SQL as
   distinctive identity evidence.

Decision rule for EACH requested profile: return its exact public profile URL
only if the candidate name or a clearly linked identity agrees AND at least two
independent, specific resume facts agree with public sources. Do not invent a
URL, infer it from a name or handle, or claim to have opened a page you could
not inspect. Give low confidence and an empty URL when evidence is weak,
conflicting, unavailable, or no profile exists in search results. An empty
result is preferable to identifying the wrong person.

Return a short match_summary describing what you actually found. In
match_evidence, provide one separate item per corroborated fact, each starting
with 'linkedin:' or 'github:' for the profile it supports. Explain uncertainty
in the summary. Never output phone numbers or email addresses."""


def _clean(value: str) -> str:
    return re.sub(r"\s+", " ", value or "").strip()


def _client():
    if not os.environ.get("OPENAI_API_KEY"):
        raise RuntimeError("OPENAI_API_KEY is not set; GPT enrichment was skipped.")
    try:
        from openai import OpenAI
    except ImportError as exc:
        raise RuntimeError("Missing OpenAI SDK. Install dependencies with: python -m pip install -r requirements.txt") from exc
    return OpenAI(timeout=75.0, max_retries=0)


def _json_schema(name: str, properties: dict) -> dict:
    return {
        "format": {
            "type": "json_schema",
            "name": name,
            "strict": True,
            "schema": {
                "type": "object",
                "properties": properties,
                "required": list(properties),
                "additionalProperties": False,
            },
        }
    }


def _parse_json(text: str) -> dict:
    text = text or ""
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end < start:
        raise ValueError("GPT returned no JSON object.")
    return json.loads(text[start:end + 1])


def infer_role(record: dict[str, str], model: str = DEFAULT_MODEL) -> str:
    """Infer one role from resume skills and project titles only."""
    evidence = {
        "technical_skills": _clean(str(record.get("technical_skills", "")))[:3000],
        "project_titles": _clean(str(record.get("projects", "")))[:3000],
    }
    if not any(evidence.values()):
        return ""
    try:
        response = _client().responses.create(
            model=model,
            instructions=(
                "Infer one concise professional role supported by the evidence. Do not infer seniority. "
                "If evidence is insufficient, return an empty role and confidence 0."
            ),
            input=json.dumps(evidence, ensure_ascii=False),
            text=_json_schema("role_inference", {
                "role": {"type": "string"},
                "confidence": {"type": "number"},
            }),
        )
        answer = _parse_json(response.output_text)
        role = _clean(str(answer.get("role", "")))
        confidence = float(answer.get("confidence", 0))
        return role if role and confidence >= 0.65 else ""
    except Exception as exc:
        raise RuntimeError(f"OpenAI role inference failed: {exc}") from exc


def _canonical_profile_url(value: object, field: str) -> str:
    candidate = _clean(str(value or "")).rstrip(".,;)")
    if not candidate:
        return ""
    if not candidate.startswith(("https://", "http://")):
        candidate = "https://" + candidate
    parsed = urlparse(candidate)
    host = (parsed.hostname or "").lower()
    path_parts = [part for part in parsed.path.split("/") if part]
    if field == "linkedin":
        valid = host in {"linkedin.com", "www.linkedin.com"} and len(path_parts) == 2 and path_parts[0].lower() == "in"
    else:
        reserved = {"about", "apps", "blog", "collections", "contact", "features", "login", "marketplace", "new", "orgs", "organizations", "pricing", "search", "settings", "signup", "site", "sponsors", "topics"}
        valid = host in {"github.com", "www.github.com"} and len(path_parts) == 1 and path_parts[0].lower() not in reserved
    return f"https://{host}{parsed.path.rstrip('/')}" if valid else ""


def _response_sources(response) -> set[str]:
    """Get sources attached to actual Responses web-search results/citations."""
    sources: set[str] = set()
    try:
        output = response.model_dump().get("output", [])
    except Exception:
        output = []
    for item in output:
        if item.get("type") == "web_search_call":
            action = item.get("action", {})
            for source in action.get("sources", []):
                if source.get("url"):
                    sources.add(str(source["url"]))
        elif item.get("type") == "message":
            for content in item.get("content", []):
                for annotation in content.get("annotations", []):
                    if annotation.get("type") == "url_citation" and annotation.get("url"):
                        sources.add(str(annotation["url"]))
    return sources


def _response_search_queries(response) -> list[str]:
    """Return search queries actually issued by the Responses web-search tool."""
    queries: list[str] = []
    try:
        output = response.model_dump().get("output", [])
    except Exception:
        output = []
    for item in output:
        if item.get("type") != "web_search_call":
            continue
        action = item.get("action", {})
        if action.get("query"):
            queries.append(str(action["query"]))
        queries.extend(str(value) for value in action.get("queries", []) if value)
    return list(dict.fromkeys(queries))


def _profile_search_hints(record: dict[str, str], name: str) -> list[str]:
    """Build exact-name and distinctive-résumé queries for LinkedIn/GitHub."""
    hints = [f'site:linkedin.com/in "{name}"', f'site:github.com "{name}"']
    seen = {hint.lower() for hint in hints}
    for field in ("projects", "education_details", "experience_details", "certifications", "achievements", "technical_skills"):
        raw = EMAIL_RE.sub("", str(record.get(field, "") or ""))
        raw = PHONE_RE.sub("", raw)
        for part in re.split(r"[;|\n]+", raw):
            term = _clean(part).strip(" \t\"'.,:;-")[:65]
            if len(term) < 5 or len(term.split()) > 9:
                continue
            for domain in ("linkedin.com/in", "github.com"):
                hint = f'site:{domain} "{name}" "{term}"'
                if hint.lower() not in seen:
                    hints.append(hint)
                    seen.add(hint.lower())
                    if len(hints) >= 10:
                        return hints
    return hints


def find_missing_social_profiles(
    record: dict[str, str], model: str = DEFAULT_MODEL, fields: Iterable[str] | None = None
) -> dict[str, object]:
    """Search for missing profiles using resume details, excluding email and phone."""
    requested = set(fields) if fields is not None else {"linkedin", "github"}
    missing = {field for field in requested & {"linkedin", "github"} if not _clean(str(record.get(field, "")))}
    result: dict[str, object] = {
        "linkedin": _clean(str(record.get("linkedin", ""))),
        "github": _clean(str(record.get("github", ""))),
        "sources": [],
        "search_queries": [],
        "match_summary": "",
        "match_evidence": [],
    }
    if not missing:
        return result
    name = _clean(str(record.get("name", "")))
    if not name:
        return result

    # Use every extracted resume field except the filename/path and direct contact
    # fields. Also redact embedded phone numbers or emails in any other field.
    evidence: dict[str, object] = {
        "candidate_name": name[:160],
        "search_for": sorted(missing),
        "targeted_search_queries": _profile_search_hints(record, name[:160]),
    }
    excluded = {"file", "name", "mobile", "email", "role_inference_status", "role_inference_error"}
    for field, value in record.items():
        if field in excluded or value is None:
            continue
        text = EMAIL_RE.sub("", str(value))
        text = PHONE_RE.sub("", text)
        evidence[field] = _clean(text)[:5000]

    try:
        response = _client().responses.create(
            model=model,
            instructions=PROFILE_SEARCH_INSTRUCTIONS,
            input=json.dumps(evidence, ensure_ascii=False),
            tools=[{"type": "web_search"}],
            tool_choice="required",
            include=["web_search_call.action.sources"],
            text=_json_schema("public_profile_search", {
                "linkedin": {"type": "string"},
                "linkedin_confidence": {"type": "number"},
                "github": {"type": "string"},
                "github_confidence": {"type": "number"},
                "match_summary": {"type": "string"},
                "match_evidence": {"type": "array", "items": {"type": "string"}},
            }),
        )
        answer = _parse_json(response.output_text)
        sources = _response_sources(response)
        facts = answer.get("match_evidence", [])
        if isinstance(facts, str):
            facts = [facts]
        facts = [_clean(str(item))[:400] for item in facts if _clean(str(item))][:12]
        for field in missing:
            url = _canonical_profile_url(answer.get(field), field)
            confidence = float(answer.get(f"{field}_confidence", 0) or 0)
            field_facts = [fact for fact in facts if fact.lower().startswith(f"{field}:")]
            # Require a direct search source, high confidence, and two facts for this profile.
            if (url and url in {_canonical_profile_url(source, field) for source in sources}
                    and confidence >= 0.85 and len(field_facts) >= 2):
                result[field] = url
        result["sources"] = sorted(sources)
        result["search_queries"] = _response_search_queries(response)
        result["match_summary"] = _clean(str(answer.get("match_summary", "")))[:1000]
        result["match_evidence"] = facts
        return result
    except Exception as exc:
        raise RuntimeError(f"OpenAI profile search failed: {exc}") from exc


def find_missing_social_profiles_with_retry(
    record: dict[str, str], model: str = DEFAULT_MODEL, attempts: int = 2,
    fields: Iterable[str] | None = None,
) -> dict[str, object]:
    """Retry a short time on rate limits, but never retry daily quota exhaustion."""
    for attempt in range(attempts):
        try:
            return find_missing_social_profiles(record, model, fields=fields)
        except RuntimeError as exc:
            message = str(exc).lower()
            if attempt + 1 >= attempts or "429" not in message and "rate limit" not in message:
                raise
            if any(marker in message for marker in ("per day", "daily", "quota")):
                raise
            time.sleep(min(5 * (attempt + 1), 15))
    return {"linkedin": "", "github": "", "sources": [], "search_queries": [], "match_summary": "", "match_evidence": []}


def infer_role_with_retry(
    record: dict[str, str], model: str = DEFAULT_MODEL, fallback_model: str = "", attempts: int = 3
) -> str:
    """Retry transient OpenAI failures and optionally try a configured fallback."""
    transient = ("timeout", "connection", "network", "429", "500", "502", "503", "504", "unavailable")
    last_error: RuntimeError | None = None
    for attempt in range(attempts):
        try:
            return infer_role(record, model)
        except RuntimeError as exc:
            last_error = exc
            if attempt + 1 >= attempts or not any(word in str(exc).lower() for word in transient):
                break
            time.sleep(min(2 ** attempt, 8))
    if fallback_model and fallback_model != model:
        return infer_role(record, fallback_model)
    if last_error:
        raise last_error
    return ""
