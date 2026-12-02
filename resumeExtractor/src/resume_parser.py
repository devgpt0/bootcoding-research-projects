"""Rule-based resume parser. No LLM / ML: regexes, section headings and a skills dictionary.

Input : plain text (as produced by Textract, one line per LINE block, in reading order)
Output: dict with name, role, email, phone, experience, skills, projects, certifications, ...
"""
import re
from datetime import date

from skills import SECTION_ALIASES, ROLE_WORDS, NAME_STOP, SKILLS, CERT_KEYWORDS, SOFT_SKILLS, STATES, CITIES, COUNTRIES

EMAIL_RE = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")
# Indian-friendly + international: optional +CC, 10 digits starting 6-9, or generic 10-13 digit numbers
PHONE_RE = re.compile(r"(?<!\d)(?:\+?\d{1,3}[\s\-.]?)?(?:\(?\d{2,5}\)?[\s\-.]?){1,3}\d{3,5}(?!\d)")
PHONE_LABEL_RE = re.compile(r"\b(?:phone|mobile|telephone|tel|contact|whatsapp)\b", re.I)
NON_PHONE_LABEL_RE = re.compile(r"\b(?:roll|registration|student|application|employee|account|pin|postal|zip)\s*(?:number|no\.?|#|id)?\b", re.I)
URL_RE = re.compile(r"(?:https?://)?(?:www\.)?(?:linkedin\.com|github\.com)/[A-Za-z0-9_\-./%]+", re.I)
BULLET_RE = re.compile(r"^\s*(?:[•●▪■‣⁃∙·*\-–—>»●○◦▪]+|\d+[.)])\s*")

MONTHS = {m: i for i, m in enumerate(
    ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1)}
_MON = r"(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)"
_DATE = rf"(?:{_MON}\.?\s*,?\s*\d{{2,4}}|\d{{1,2}}[/\-]\d{{4}}|\d{{4}})"
RANGE_RE = re.compile(
    rf"(?P<start>{_DATE})\s*(?:-|–|—|to|until)\s*(?P<end>{_DATE}|present|current|till date|till now|now|ongoing)",
    re.I,
)
EXP_STATED_RE = re.compile(
    r"(\d{1,2}(?:\.\d{1,2})?)\s*\+?\s*(?:years?|yrs?)(?:\s*(?:and|&)?\s*(\d{1,2})\s*(?:months?|mos?))?"
    r"(?:\s+of)?\s+(?:\w+\s+){0,3}?(?:experience|exp)", re.I)
EXP_STATED_RE2 = re.compile(r"experience\s*[:\-]?\s*(\d{1,2}(?:\.\d{1,2})?)\s*\+?\s*(?:years?|yrs?)", re.I)


# ----------------------------------------------------------------- helpers
def _norm_heading(line: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^a-z& ]", " ", line.lower()).replace("&", " and ")).strip()


_HEADING_LOOKUP = {a: k for k, v in SECTION_ALIASES.items() for a in v}

# An ALL-CAPS short line containing one of these words is treated as a heading even if the exact wording
# is not in SECTION_ALIASES (e.g. "ACADEMIC PROFILE", "TECHNICAL SKILLS & TOOLS"). Order matters.
KEYWORD_HEADINGS = [
    ("education", re.compile(r"\b(education|educational|academics?|qualifications?|scholastic)\b", re.I)),
    ("projects", re.compile(r"\bprojects?\b", re.I)),
    ("skills", re.compile(r"\b(skills?|competenc(?:y|ies)|expertise|proficiency)\b", re.I)),
    ("certifications", re.compile(r"\b(certifications?|certificates?|licen[cs]es?|courses?)\b", re.I)),
    ("internship", re.compile(r"\b(internships?|apprenticeship|industrial training|summer training)\b", re.I)),
    ("experience", re.compile(r"\b(experience|employment)\b", re.I)),
    ("achievements", re.compile(r"\b(achievements?|awards?|honou?rs|accomplishments)\b", re.I)),
    ("interests", re.compile(r"\b(interests?|hobbies|hobby)\b", re.I)),
    ("personal", re.compile(r"\b(declaration|references?|strengths?)\b", re.I)),
    ("summary", re.compile(r"\b(summary|objective|profile)\b", re.I)),
]
# Lines that mean "the content part of the resume is over" (declaration / signature block)
END_MARKER_RE = re.compile(r"^\W*(i hereby declare|i do hereby declare|i declare that|place\s*:|date\s*:|signature)", re.I)


def _keyword_heading(line, norm):
    letters = re.sub(r"[^A-Za-z]", "", line)
    if not letters or not line.isupper() or len(line) > 45 or len(norm.split()) > 5 or re.search(r"\d", line):
        return None
    for key, rx in KEYWORD_HEADINGS:
        if rx.search(norm):
            return key
    return None


_INLINE_HEAD_RE = re.compile(r"^([A-Z][A-Z &/]{2,40}?)\s*[\u2022\u25aa\u25cf\u25a0\u25e6\u25b8\u25ba\u2023\u2043:|]\s*(\S.*)$")


def _explode_inline_headings(lines):
    """'EDUCATION • B.Tech in ...' (heading and its first line merged by a two-column layout) -> two lines."""
    out = []
    for ln in lines:
        m = _INLINE_HEAD_RE.match(ln.strip())
        if m:
            head = m.group(1).strip()
            n = _norm_heading(head)
            if _HEADING_LOOKUP.get(n) or _keyword_heading(head, n):
                out.extend([head, m.group(2).strip()])
                continue
        out.append(ln)
    return out


def split_sections(lines):
    lines = _explode_inline_headings(lines)
    """Return (header_lines, {section: [lines]}). A heading is a short line matching an alias."""
    header, sections, current = [], {}, None
    for ln in lines:
        s = ln.strip()
        if not s:
            continue
        key = None
        if END_MARKER_RE.match(s):
            current = "personal"
            sections.setdefault(current, []).append(s)
            continue
        if len(s) <= 45:
            n = _norm_heading(s.rstrip(":"))
            key = _HEADING_LOOKUP.get(n) or _keyword_heading(s.rstrip(":"), n)
            # "Skills: Python, Java" on one line -> heading + inline content
            if key is None and ":" in s:
                head, _, rest = s.partition(":")
                k2 = _HEADING_LOOKUP.get(_norm_heading(head))
                # "Languages: Python, Java" inside Skills is a skill category, not the spoken-languages section
                if k2 == "languages" and current == "skills":
                    k2 = None
                if k2 and rest.strip():
                    current = k2
                    sections.setdefault(current, []).append(rest.strip())
                    continue
        if key:
            current = key
            sections.setdefault(current, [])
        elif current is None:
            header.append(s)
        else:
            sections[current].append(s)
    return header, sections


def _clean_bullet(s):
    return BULLET_RE.sub("", s).strip()


# ----------------------------------------------------------------- fields
def extract_email(text):
    m = EMAIL_RE.findall(text)
    return m[0].lower() if m else None


def extract_phone(text, allow_unlabeled=True):
    """Prefer contact-block/labeled phones and reject likely student or application IDs."""
    candidates = []
    for match in PHONE_RE.finditer(text):
        raw = match.group().strip()
        digits = re.sub(r"\D", "", raw)
        if not 10 <= len(digits) <= 13:
            continue
        if re.fullmatch(r"(19|20)\d{2}\D*(19|20)\d{2}", raw):
            continue
        context = text[max(0, match.start() - 40):match.end() + 24]
        phone_labeled = bool(PHONE_LABEL_RE.search(context))
        if NON_PHONE_LABEL_RE.search(context) and not phone_labeled:
            continue
        indian_mobile = (len(digits) == 10 and digits[0] in "6789") or (
            len(digits) == 12 and digits.startswith("91") and digits[2] in "6789"
        )
        explicit_country = raw.startswith("+") or (len(digits) == 12 and digits.startswith("91"))
        if not allow_unlabeled and not (phone_labeled or raw.startswith("+")):
            continue
        if not (indian_mobile or phone_labeled or raw.startswith("+")):
            continue
        score = (5 if phone_labeled else 0) + (3 if raw.startswith("+") else 0) + (2 if indian_mobile else 0)
        candidates.append((score, match.start(), digits, raw, explicit_country))
    if not candidates:
        return None
    _, _, digits, raw, explicit_country = max(candidates, key=lambda item: (item[0], -item[1]))
    if len(digits) == 12 and digits.startswith("91"):
        return "+" + digits if raw.startswith("+") else digits[2:]
    if len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    if len(digits) == 10:
        return digits
    return "+" + digits if raw.startswith("+") or explicit_country else digits


def extract_links(text):
    return sorted({u if u.startswith("http") else "https://" + u for u in URL_RE.findall(text)})


def _name_matching_email(text, email):
    """Find 2-4 consecutive words anywhere in the text whose first word starts the email name and whose last
    word ends it (ayushbhujade2005@... -> 'Ayush Moreshwar Bhujade'). Very reliable, so it is tried first."""
    if not email:
        return None
    local = re.sub(r"[^a-z]", "", email.split("@")[0].lower())
    if len(local) < 5:
        return None
    for ln in text.splitlines():
        words = re.findall(r"[A-Za-z][A-Za-z.'\-]*", ln)
        for i in range(len(words)):
            for j in range(i + 1, min(i + 4, len(words))):
                first, last = words[i].lower().strip("."), words[j].lower().strip(".")
                if len(first) >= 3 and len(last) >= 3 and local.startswith(first) and local.endswith(last) \
                        and len(first) + len(last) <= len(local) + 1:
                    return " ".join(w.capitalize() if w.isupper() or w.islower() else w for w in words[i:j + 1])
    return None


def extract_name(header_lines, email, text=""):
    """Name = word run matching the email, else first short, mostly-alphabetic top line that isn't contact info / a role."""
    verified = _name_matching_email(text, email)
    if verified:
        return verified
    cands = header_lines[:10]
    for ln in cands:
        s = ln.strip()
        if EMAIL_RE.search(s) or re.search(r"\d{5,}", s) or URL_RE.search(s):
            continue
        words = re.findall(r"[A-Za-z][A-Za-z.'\-]*", s)
        if not 2 <= len(words) <= 4 or len(s) > 40:
            continue
        lowered = {w.lower().strip(".") for w in words}
        if lowered & NAME_STOP or lowered & set(ROLE_WORDS):
            continue
        if re.search(r"[^A-Za-z.'\- ]", s):
            continue
        return " ".join(w.capitalize() if w.isupper() or w.islower() else w for w in words)
    # An unseparated email local-part is ambiguous (it can be a username), so leave name blank.
    if email:
        local = re.split(r"[._\-\d]+", email.split("@")[0])
        local = [part for part in local if len(part) > 1]
        if 2 <= len(local) <= 3 and not ({part.lower() for part in local} & NAME_STOP):
            return " ".join(part.capitalize() for part in local)
    return None


def extract_role(header_lines, summary_lines, name):
    """Choose a concise title segment from the header instead of copying contact/tagline text."""
    role_pattern = re.compile(r"\b(?:" + "|".join(re.escape(word) for word in ROLE_WORDS) + r")\b", re.I)
    for ln in header_lines[:12]:
        s = ln.strip()
        if name and s.casefold() == name.casefold():
            continue
        if EMAIL_RE.search(s) or URL_RE.search(s) or re.search(r"\d{6,}", s) or len(s) > 100:
            continue
        s = re.sub(r"^(?:designation|role|position|applying for|objective)\s*[:\-]\s*", "", s, flags=re.I)
        segments = [part.strip(" ,:-") for part in re.split(r"[|•;]|\s*:\s*", s) if part.strip(" ,:-")]
        candidates = [part for part in segments if len(part) <= 65 and role_pattern.search(part)]
        if candidates:
            return min(candidates, key=len)
    # fallback: "seeking the position of X" / "as a X" in summary
    for ln in summary_lines[:6]:
        m = re.search(r"(?:position|role|post|opportunity)\s+(?:of|as)\s+(?:an?\s+)?([A-Z][\w+#./ \-]{2,40}?)(?:[,.]| in | at | with )", ln)
        if m:
            return m.group(1).strip()
    return None


def _parse_date(s, end=False):
    s = s.strip().lower()
    if s in {"present", "current", "till date", "till now", "now", "ongoing"}:
        t = date.today()
        return t.year, t.month
    m = re.match(rf"({_MON})\.?\s*,?\s*(\d{{2,4}})", s)
    if m:
        y = int(m.group(2)); y += 2000 if y < 100 else 0
        return y, MONTHS[m.group(1)[:3]]
    m = re.match(r"(\d{1,2})[/\-](\d{4})", s)
    if m:
        return int(m.group(2)), int(m.group(1))
    m = re.match(r"(\d{4})$", s)
    if m:
        return int(m.group(1)), (12 if end else 1)
    return None


def extract_experience(exp_lines, full_text):
    """Return (total_years, method). Prefer explicit statement; else merge date ranges in Experience."""
    m = EXP_STATED_RE.search(full_text)
    if m:
        yrs = float(m.group(1)) + (int(m.group(2)) / 12 if m.group(2) else 0)
        return round(yrs, 1), "stated"
    m = EXP_STATED_RE2.search(full_text)
    if m:
        return float(m.group(1)), "stated"
    intervals = []
    for ln in exp_lines:
        for r in RANGE_RE.finditer(ln):
            a, b = _parse_date(r.group("start")), _parse_date(r.group("end"), end=True)
            if a and b:
                s, e = a[0] * 12 + a[1], b[0] * 12 + b[1]
                if e >= s and e - s < 12 * 45:
                    intervals.append((s, e))
    if not intervals:
        return 0.0, "none"
    intervals.sort()
    merged = [list(intervals[0])]
    for s, e in intervals[1:]:
        if s <= merged[-1][1]:
            merged[-1][1] = max(merged[-1][1], e)
        else:
            merged.append([s, e])
    months = sum(e - s for s, e in merged)
    return round(months / 12, 1), "computed"


_ACTION_TAIL_RE = re.compile(
    r"\s*[-\u2013\u2014:|]\s*(?=(?:completed|developed|built|worked|designed|created|responsible|implemented|assisted|learn(?:ed|t)|"
    r"gained|collaborated|worked|contributed|participated|managed|led|performed|analy[sz]ed)\b)", re.I)


def extract_jobs(exp_lines):
    """Group experience section into jobs: a new job starts on a line containing a date range."""
    jobs, cur = [], None
    for ln in exp_lines:
        r = RANGE_RE.search(ln)
        is_bullet = bool(BULLET_RE.match(ln))
        if r and not is_bullet:
            title = ln[:r.start()].strip(" ,|-–—()") or ln[r.end():].strip(" ,|-–—()")
            if not title and cur is not None and not cur["duration"] and not cur["details"]:
                cur["duration"] = r.group(0)  # dates sit on their own line under the job title
                continue
            if cur is not None and not cur["duration"] and not cur["details"] and len(cur["title_company"]) <= 60:
                # a short line without dates right above (e.g. the company name) belongs to this job
                title = f"{cur['title_company']} | {title}" if title else cur["title_company"]
                cur = None
            if cur:
                jobs.append(cur)
            cur = {"title_company": title, "duration": r.group(0), "details": []}
            continue
        if cur is None:
            cur = {"title_company": _clean_bullet(ln), "duration": None, "details": []}
        elif not is_bullet and not cur["details"] and len(ln) < 80 and cur["title_company"] and cur.get("_cont", 0) < 1:
            cur["title_company"] += " | " + ln.strip()
            cur["_cont"] = 1
        else:
            cur["details"].append(_clean_bullet(ln))
    if cur:
        jobs.append(cur)
    for j in jobs:
        j.pop("_cont", None)
        tc = j["title_company"] or ""
        m = _ACTION_TAIL_RE.search(tc)
        if m and m.start() > 3:
            j["details"].insert(0, tc[m.start():].lstrip(" -\u2013\u2014:|"))
            j["title_company"] = tc[:m.start()].strip(" -\u2013\u2014:|,")
        if not j["duration"]:  # "Duration: 2 months", "(3 months)", "Summer 2023", "June 2023"
            blob = " ".join([j["title_company"] or ""] + j["details"][:3])
            m = (re.search(r"(\d+(?:\.\d+)?\s*\+?\s*(?:weeks?|wks?|months?|mos?)\b)", blob, re.I)
                 or re.search(rf"({_MON}\.?\s*,?\s*(?:19|20)\d{{2}})", blob, re.I)
                 or re.search(r"((?:19|20)\d{2})", blob))
            j["duration"] = m.group(1).strip() if m else None
    return jobs


_PLACE_RE = re.compile(r"\b(" + "|".join(re.escape(x) for x in sorted(set(STATES + CITIES + COUNTRIES), key=len, reverse=True)) + r")\b",
                       re.I)
_LOC_LABEL_RE = re.compile(r"^\W*(?:current\s+|permanent\s+)?(?:address|location|city|residence|based in)\s*[:\-]\s*(.+)$", re.I)


def extract_location(header_lines, all_lines):
    """Location = the place text (city / state / country) found in the contact block at the top of the resume,
    or after an 'Address:' / 'Location:' label anywhere."""
    found = []
    for ln in header_lines[:12]:
        for seg in re.split(r"[|•·;]|\s{2,}|\s[-–—]\s", ln):
            seg = seg.strip(" ,:-")
            m = _LOC_LABEL_RE.match(seg)
            seg = m.group(1).strip() if m else seg
            if not seg or len(seg) > 60 or EMAIL_RE.search(seg) or URL_RE.search(seg) or re.search(r"linkedin|github", seg, re.I):
                continue
            if len(re.sub(r"\D", "", seg)) >= 8:  # a phone number
                continue
            if _PLACE_RE.search(seg) and seg.lower() not in [f.lower() for f in found]:
                found.append(seg)
    if not found:
        for ln in all_lines:
            m = _LOC_LABEL_RE.match(ln)
            if m and len(m.group(1)) <= 80 and _PLACE_RE.search(m.group(1)):
                found.append(m.group(1).strip(" ,."))
                break
    return ", ".join(found[:3]) or None


def extract_profile_links(text):
    """(linkedin, github). Only URLs written out in the text can be found: if the resume shows just the word
    'LinkedIn' as a clickable link, the address is not part of the extracted text."""
    urls = [u.rstrip(".,;)") for u in URL_RE.findall(text)]
    urls = [u if u.lower().startswith("http") else "https://" + u for u in urls]
    linkedin = next((u for u in urls if "linkedin.com" in u.lower()), None)
    gh = [u for u in urls if "github.com" in u.lower()]
    github = min(gh, key=lambda u: u.rstrip("/").count("/")) if gh else None  # profile link beats repo link
    return linkedin, github


_INTERN_RE = re.compile(r"\b(interns?|internship|trainee|apprentice)\b", re.I)


def split_title_company(tc):
    parts = [p.strip() for p in re.split(r"\s+[-–—|@]\s+|\s+at\s+|\s*\|\s*", tc or "") if p.strip()]
    if not parts:
        return "", ""
    title = next((p for p in parts if any(re.search(rf"\b{re.escape(w)}\b", p.lower()) for w in ROLE_WORDS)), parts[0])
    company = ", ".join(p for p in parts if p != title)
    return title, company


def months_from_durations(durations, inclusive=False):
    """Total months covered by date ranges such as 'Jun 2021 - Present' (overlaps counted once)."""
    iv, extra = [], 0
    for d in durations:
        r = RANGE_RE.search(d or "")
        if not r:
            m = re.match(r"\s*(\d+(?:\.\d+)?)\s*\+?\s*(weeks?|wks?|months?|mos?)\b", d or "", re.I)
            if m:
                n = float(m.group(1))
                extra += int(round(n / 4.3)) if m.group(2).lower().startswith("w") else int(round(n))
            continue
        a, b = _parse_date(r.group("start")), _parse_date(r.group("end"), end=True)
        if a and b:
            st, en = a[0] * 12 + a[1], b[0] * 12 + b[1]
            if en >= st and en - st < 12 * 45:
                iv.append((st, en + (1 if inclusive else 0)))
    if not iv:
        return extra
    iv.sort()
    merged = [list(iv[0])]
    for st, en in iv[1:]:
        if st <= merged[-1][1]:
            merged[-1][1] = max(merged[-1][1], en)
        else:
            merged.append([st, en])
    return sum(en - st for st, en in merged) + extra


def _job_text(j):
    title, company = split_title_company(j["title_company"])
    s = f"{title} - {company}" if company else title
    if j.get("duration") and j["duration"].lower() not in (j["title_company"] or "").lower():
        return f"{s} ({j['duration']})"  # not repeated when the title line already contains it
    return s


def extract_skills(skill_lines, full_text):
    """Dictionary match over the whole text + comma/pipe-split of the Skills section."""
    found = {}
    for sk in SKILLS:
        pat = r"(?<![A-Za-z0-9+#.])" + re.escape(sk) + r"(?![A-Za-z0-9+#]|\.[A-Za-z])"
        if re.search(pat, full_text, re.I if len(sk) > 3 else 0) or (len(sk) <= 3 and re.search(pat, full_text)):
            found[sk.lower()] = sk
    listed = []
    for ln in skill_lines:
        ln = _clean_bullet(ln)
        if ":" in ln and len(ln.split(":", 1)[0]) < 30:  # "Languages: Python, Java"
            ln = ln.split(":", 1)[1]
        ln = re.sub(r"[()\[\]]", ",", ln)  # "AWS (Lambda, S3)" -> AWS, Lambda, S3
        for part in re.split(r"[,|;•·/]\s*|\s{3,}", ln):
            part = part.strip(" .-")
            if 1 < len(part) <= 30 and not re.search(r"\d{4}", part):
                listed.append(part)
    seen = set(found)
    for p in listed:
        if p.lower() not in seen:
            found[p.lower()] = p
            seen.add(p.lower())
    return sorted((v for k, v in found.items() if k not in SOFT_SKILLS), key=str.lower)


_PROJ_META_RE = re.compile(r"^\W*(link|links|github|demo|live|tech(?:nologies)?(?: used)?|tools?|stack|role|description)\b\s*[:\-]", re.I)


def _is_project_title(ln):
    t = ln.strip()
    if BULLET_RE.match(t) or _PROJ_META_RE.match(t) or not t or t[0].islower():
        return False
    if RANGE_RE.search(t) and len(t) <= 120:
        return True
    return len(t) <= 70 and not t.endswith((".", ",", ";"))


def extract_projects(lines):
    """A project starts at a short title line (or one with a date range). Bullets, 'Link:' lines, sentences ending
    in a full stop and lines starting in lower case are description."""
    projects, cur = [], None
    for ln in lines:
        if _is_project_title(ln) or (cur is None and BULLET_RE.match(ln)):
            if cur:
                projects.append(cur)
            name = RANGE_RE.sub("", _clean_bullet(ln))
            name = re.sub(r"\(\s*[,\-\u2013\u2014]?\s*\)", "", name).strip(" :-\u2013\u2014|,()")
            cur = {"name": name or _clean_bullet(ln), "description": []}
        elif cur is None:
            cur = {"name": _clean_bullet(ln)[:80], "description": []}
        else:
            cur["description"].append(_clean_bullet(ln))
    if cur:
        projects.append(cur)
    for p in projects:
        p["description"] = " ".join(p["description"]).strip()
    return projects


def extract_certifications(lines, full_text):
    certs = []
    for ln in lines:
        c = _clean_bullet(ln)
        if len(c) > 3:
            certs.append(c)
    if not certs:  # no section found: sniff lines that look like certifications
        for ln in full_text.splitlines():
            if re.search(CERT_KEYWORDS, ln) and re.search(r"\b(AWS|Azure|Google|Oracle|Cisco|PMP|Scrum|Coursera|Udemy|NPTEL|Microsoft)\b", ln, re.I):
                certs.append(_clean_bullet(ln))
    seen, out = set(), []
    for c in certs:
        if c.lower() not in seen:
            seen.add(c.lower()); out.append(c)
    return out


EDU_DEGREE_RE = re.compile(
    r"\b(b\.?\s?tech|m\.?\s?tech|b\.?e\.?|m\.?e\.?|b\.?sc|m\.?sc|b\.?ca|m\.?ca|b\.?com|m\.?com|b\.?a\.?|m\.?a\.?|bba|mba|"
    r"ph\.?d|diploma|bachelors?|masters?|hsc|ssc|12th|10th|xii|x|intermediate|secondary|higher secondary|pgdm|b\.?arch)\b", re.I)
EDU_INST_RE = re.compile(
    r"\b(college|university|institute|institution|school|academy|polytechnic|iit|nit|iiit|vidyalaya|vidyapeeth|"
    r"campus|faculty|board)\b|\b(iit|nit|iiit|bits|vit|srm|mit)\b", re.I)
EDU_FIELD_RE = re.compile(
    r"\b(engineering|science|technology|computer|commerce|arts|management|applications|electronics|mechanical|civil|"
    r"electrical|information|data|business|finance|mathematics|physics|chemistry|biology)\b", re.I)
GRADE_RE = re.compile(
    r"(?:cgpa|gpa|percentage|percent|marks|score|aggregate)\s*[:\-]?\s*(\d+(?:\.\d+)?\s*(?:/\s*\d+)?\s*%?)"
    r"|(\d{2,3}(?:\.\d+)?\s*%)", re.I)
MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
SINGLE_DATE_RE = re.compile(rf"(?:expected|graduated|graduation|batch|passing year|year of passing|class of|completed)?\s*"
                            rf"[:\-]?\s*({_MON}\.?\s*,?\s*(?:19|20)\d{{2}}|\d{{1,2}}[/\-](?:19|20)\d{{2}}|(?:19|20)\d{{2}})", re.I)


def _edu_date_str(s):
    """'Aug 2018' if a month is given, '2018' if only a year, 'Present' for ongoing."""
    s = s.strip().lower()
    if s in {"present", "current", "till date", "till now", "now", "ongoing"}:
        return "Present"
    m = re.match(rf"({_MON})\.?\s*,?\s*(\d{{2,4}})", s)
    if m:
        y = int(m.group(2)); y += 2000 if y < 100 else 0
        return f"{MONTH_NAMES[MONTHS[m.group(1)[:3]] - 1]} {y}"
    m = re.match(r"(\d{1,2})[/\-]((?:19|20)\d{2})", s)
    if m and 1 <= int(m.group(1)) <= 12:
        return f"{MONTH_NAMES[int(m.group(1)) - 1]} {m.group(2)}"
    m = re.search(r"(?:19|20)\d{2}", s)
    return m.group(0) if m else ""


def _parse_edu_entry(lines):
    text = " | ".join(_clean_bullet(l) for l in lines)
    start = end = ""
    r = RANGE_RE.search(text)
    if r:
        start, end = _edu_date_str(r.group("start")), _edu_date_str(r.group("end"))
        text = text[:r.start()] + " | " + text[r.end():]
    else:
        d = SINGLE_DATE_RE.search(text)
        if d:
            end = _edu_date_str(d.group(1))
            text = text[:d.start()] + " | " + text[d.end():]
    grade = ""
    g = GRADE_RE.search(text)
    if g:
        grade = (g.group(1) or g.group(2)).strip()
        text = text[:g.start()] + " | " + text[g.end():]
    text = re.sub(r"\b(?:cgpa|gpa|percentage|grade)\b\s*[:\-]?", " ", text, flags=re.I)
    degree = college = field = ""
    for seg in re.split(r"\s*[,|•]\s*|\s+[-–—]\s+|\s{3,}", text):
        seg = seg.strip(" :-–—")
        if seg.count("(") > seg.count(")"):
            seg += ")"
        elif seg.count(")") > seg.count("("):
            seg = seg.rstrip(")").strip()
        if len(seg) < 2:
            continue
        if EDU_INST_RE.search(seg) and not college:
            college = seg
        elif EDU_DEGREE_RE.search(seg) and not degree:
            degree = seg
        elif EDU_FIELD_RE.search(seg) and not field and len(seg) <= 60:
            field = seg
    if degree and field and not re.search(r"\b(in|of)\b", degree, re.I):
        degree = f"{degree} ({field})"
    return {"degree": degree, "college": college, "start": start, "end": end, "grade": grade}


def extract_education(lines):
    """Parse education records, assigning detached score/date lists by source order only when unambiguous."""
    entries, cur, has_deg, has_inst = [], [], False, False
    for ln in lines:
        d = bool(EDU_DEGREE_RE.search(ln))
        i = bool(EDU_INST_RE.search(ln))
        if cur and ((d and has_deg) or (i and has_inst)):
            entries.append(cur); cur, has_deg, has_inst = [], False, False
        cur.append(ln)
        has_deg, has_inst = has_deg or d, has_inst or i
    if cur:
        entries.append(cur)
    out = [e for e in map(_parse_edu_entry, entries) if e["degree"] or e["college"]]
    if not out:
        return []

    # Textract can flatten a resume's two-column education block as qualifications first,
    # then a separate list of scores/years. Re-associate only when the counts align exactly.
    scores, dates = [], []
    detached_score = detached_date = False
    inline_score = inline_date = False
    for ln in lines:
        has_record_label = bool(EDU_DEGREE_RE.search(ln) or EDU_INST_RE.search(ln))
        for g in GRADE_RE.finditer(ln):
            scores.append((g.group(1) or g.group(2)).strip())
            if has_record_label:
                inline_score = True
            else:
                detached_score = True
        ranges = list(RANGE_RE.finditer(ln))
        if ranges:
            for r in ranges:
                dates.append((_edu_date_str(r.group("start")), _edu_date_str(r.group("end"))))
            if has_record_label:
                inline_date = True
            else:
                detached_date = True
        else:
            singles = list(SINGLE_DATE_RE.finditer(ln))
            for d in singles:
                dates.append(("", _edu_date_str(d.group(1))))
            if singles:
                if has_record_label:
                    inline_date = True
                else:
                    detached_date = True

    if detached_score:
        if len(scores) == len(out):
            for entry, score in zip(out, scores):
                entry["grade"] = score
        elif not inline_score:
            for entry in out:
                entry["grade"] = ""
    if detached_date:
        if len(dates) == len(out):
            for entry, (start, end) in zip(out, dates):
                entry["start"], entry["end"] = start, end
        elif not inline_date:
            # The flattened text does not tell us which qualification owns each date.
            for entry in out:
                entry["start"] = entry["end"] = ""

    def key(e):  # latest first for the parser's raw JSON representation
        m = re.search(r"(?:19|20)\d{2}", e["end"] or e["start"] or "")
        return -(int(m.group(0)) if m else 0) if e["end"] != "Present" else -9999
    return sorted(out, key=key)


# ----------------------------------------------------------------- main
def _is_heading_line(ln):
    n = _norm_heading(ln.rstrip(":"))
    return bool(_HEADING_LOOKUP.get(n) or _keyword_heading(ln.rstrip(":"), n) or END_MARKER_RE.match(ln))


def _looks_like_edu_detail(ln):
    return bool(EDU_INST_RE.search(ln) or RANGE_RE.search(ln) or GRADE_RE.search(ln)
                or re.search(r"(?:19|20)\d{2}", ln) or EDU_DEGREE_RE.search(ln) or EDU_FIELD_RE.search(ln))


def education_lines_without_heading(lines, sec):
    """Fallback when no Education heading is recognised: take lines that hold a degree word AND a college/school
    word (same line or the next 2 lines). Follow-on lines are added only while they still look like education
    details (college / dates / grade) and are not a heading. Sentences ("I did my B.Com...") and lines inside the
    Experience / Internship / Certification sections are ignored."""
    skip = set(sec.get("experience", [])) | set(sec.get("internship", [])) | set(sec.get("certifications", []))
    out, used = [], set()

    def ok(ln):
        return ln not in skip and not re.match(r"^(i|we|my)\b", ln.strip(), re.I) and not _is_heading_line(ln)

    for i, ln in enumerate(lines):
        if i in used or not ok(ln) or not EDU_DEGREE_RE.search(ln):
            continue
        block = [(i, ln)]
        if i > 0 and ok(lines[i - 1]) and EDU_INST_RE.search(lines[i - 1]) and not EDU_DEGREE_RE.search(lines[i - 1]):
            block.insert(0, (i - 1, lines[i - 1]))  # college written above the degree
        for j in range(i + 1, min(i + 4, len(lines))):
            if not ok(lines[j]) or not _looks_like_edu_detail(lines[j]) or (EDU_DEGREE_RE.search(lines[j]) and j > i):
                break
            block.append((j, lines[j]))
        if not any(EDU_INST_RE.search(x) for _, x in block):
            continue
        for j, x in block:
            used.add(j)
            out.append(x)
    return out


def parse_resume(text: str) -> dict:
    text = text.replace("\r", "\n").replace(" ", " ")
    lines = [l.strip() for l in text.split("\n") if l.strip()]
    header, sec = split_sections(lines)

    header_text = "\n".join(header)
    email = extract_email(header_text) or extract_email(text)
    phone = extract_phone(header_text) or extract_phone(text, allow_unlabeled=False)
    name = extract_name(header or lines, email, text)
    linkedin, github = extract_profile_links(text)

    # Jobs: the Experience section plus the Internship section; anything titled intern/trainee counts as internship
    all_jobs = extract_jobs(sec.get("experience", [])) + extract_jobs(sec.get("internship", []))
    in_intern_section = len(extract_jobs(sec.get("internship", [])))
    work_jobs, intern_jobs = [], []
    for i, j in enumerate(all_jobs):
        is_intern = i >= len(all_jobs) - in_intern_section or _INTERN_RE.search(j["title_company"] or "")
        (intern_jobs if is_intern else work_jobs).append(j)

    exp_years, method = extract_experience([], text)  # "3.5 years of experience" written in the resume
    work_months = months_from_durations([j["duration"] for j in work_jobs])
    if method == "none" and work_months:
        exp_years, method = round(work_months / 12, 1), "computed"
    intern_months = months_from_durations([j["duration"] for j in intern_jobs], inclusive=True)

    # Skills: what the Skills section lists + tools named in projects / job bullets. Job TITLES are not scanned
    # (so "Data Science Intern" does not add "Data Science"). Without a Skills section the whole text is scanned.
    skill_sec = sec.get("skills", [])
    if skill_sec:
        scan = "\n".join(skill_sec + sec.get("projects", []) + [d for j in work_jobs + intern_jobs for d in j["details"]])
    else:
        scan = text
    skills = extract_skills(skill_sec, scan)

    notes = []
    role = extract_role(header or lines, sec.get("summary", []), name)
    if not role and (work_jobs or intern_jobs):
        role = split_title_company((work_jobs or intern_jobs)[0]["title_company"])[0] or None
        if role:
            notes.append("Role taken from latest job title (no role line at top)")
    education = extract_education(sec.get("education", []))
    if "education" not in sec:
        education = extract_education(education_lines_without_heading(lines, sec))
        notes.append("Education heading not found - education taken from degree/college lines found elsewhere"
                     if education else "Education heading not found - education left blank")

    return {
        "name": name,
        "role": role,
        "email": email,
        "phone": phone,
        "linkedin": linkedin,
        "github": github,
        "location": extract_location(header or lines, lines),
        "links": extract_links(text),
        "total_experience_years": exp_years,
        "experience_method": method,
        "summary": " ".join(sec.get("summary", []))[:600] or None,
        "skills": skills,
        "experience": work_jobs,
        "experience_details": [_job_text(j) for j in work_jobs],
        "internships": intern_jobs,
        "internship_details": [_job_text(j) for j in intern_jobs],
        "internship_months": intern_months,
        "internship_durations": [j["duration"] for j in intern_jobs if j["duration"]],
        "projects": extract_projects(sec.get("projects", [])),
        "certifications": extract_certifications(sec.get("certifications", []), text),
        # Education is read ONLY from lines under the Education heading (up to the next heading)
        "education_heading_found": "education" in sec,
        "education": education,
        "achievements": [_clean_bullet(l) for l in sec.get("achievements", [])],
        "languages": [p.strip() for l in sec.get("languages", []) for p in re.split(r"[,|;]", _clean_bullet(l)) if p.strip()],
        "notes": notes,
        "sections_found": sorted(sec.keys()),
    }
