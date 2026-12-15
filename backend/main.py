from fastapi import FastAPI, Depends, HTTPException, Header
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session
from database import engine, Base, get_db
from pydantic import BaseModel, Field
from dotenv import load_dotenv
import models
import os
import re
import json
import secrets
import hashlib
import hmac
import requests
from datetime import datetime, timedelta
from typing import Optional
from urllib.parse import quote

load_dotenv()

meta_access_token = os.getenv("META_WHATSAPP_ACCESS_TOKEN")
meta_phone_number_id = os.getenv("META_WHATSAPP_PHONE_NUMBER_ID")
meta_graph_api_version = os.getenv("META_GRAPH_API_VERSION", "v27.0")
meta_otp_template_name = os.getenv("META_OTP_TEMPLATE_NAME", "verification_code")
meta_otp_template_language = os.getenv("META_OTP_TEMPLATE_LANGUAGE", "en_US")
meta_assessment_template_name = os.getenv("META_ASSESSMENT_TEMPLATE_NAME", "candidate_assessment")
meta_assessment_template_language = os.getenv("META_ASSESSMENT_TEMPLATE_LANGUAGE", "en_US")
otp_hash_secret = os.getenv("OTP_HASH_SECRET") or meta_access_token or "local-development-otp-secret"
frontend_url = os.getenv("FRONTEND_URL", "http://127.0.0.1:3000").rstrip("/")
job_role_name = os.getenv("JOB_ROLE_NAME", "Warehouse").strip() or "Warehouse"
app = FastAPI(title="Bootcoding WhatsApp Candidate Integration")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[frontend_url, "http://localhost:3000", "http://127.0.0.1:3000"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"]
)
Base.metadata.create_all(bind=engine)


class CandidateCreate(BaseModel):
    name: str
    phone_number: str


class WhatsAppMessage(BaseModel):
    to: str
    message: str


class WhatsAppTemplateMessage(BaseModel):
    to: str
    candidate_name: str


class CandidateFlowStart(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    phone_number: str


class CandidateFlowVerify(BaseModel):
    phone_number: str
    code: str = Field(min_length=4, max_length=10)


class CandidateFlowLanguage(BaseModel):
    language: str


class CandidateFlowInterest(BaseModel):
    interested: bool


class CandidateFlowConsent(BaseModel):
    accepted: bool


class AssessmentSubmission(BaseModel):
    answers: list[int] = Field(min_length=5, max_length=5)


def send_cloud_api_message(payload: dict) -> dict:
    if not meta_access_token or not meta_phone_number_id:
        raise HTTPException(
            status_code=503,
            detail="Set META_WHATSAPP_ACCESS_TOKEN and META_WHATSAPP_PHONE_NUMBER_ID in backend/.env.",
        )
    url = f"https://graph.facebook.com/{meta_graph_api_version}/{meta_phone_number_id}/messages"
    try:
        response = requests.post(
            url,
            headers={"Authorization": f"Bearer {meta_access_token}", "Content-Type": "application/json"},
            json={"messaging_product": "whatsapp", **payload},
            timeout=20,
        )
    except requests.RequestException as error:
        raise HTTPException(status_code=502, detail=f"Could not reach Meta WhatsApp Cloud API: {error}") from error
    try:
        result = response.json()
    except ValueError:
        result = {}
    if not response.ok:
        message = result.get("error", {}).get("message", "Meta rejected the WhatsApp request.")
        raise HTTPException(status_code=502, detail=message)
    return result


def hash_otp(phone: str, code: str) -> str:
    value = f"{phone}:{code}".encode("utf-8")
    return hmac.new(otp_hash_secret.encode("utf-8"), value, hashlib.sha256).hexdigest()


def migrate_candidate_flow_otp_columns() -> None:
    """Add OTP fields to existing local SQLite databases created before Cloud API OTP."""
    from sqlalchemy import inspect, text

    inspector = inspect(engine)
    if "candidate_flows" not in inspector.get_table_names():
        return
    existing = {column["name"] for column in inspector.get_columns("candidate_flows")}
    additions = {
        "otp_hash": "VARCHAR(64)",
        "otp_expires_at": "DATETIME",
        "otp_attempts": "INTEGER NOT NULL DEFAULT 0",
    }
    with engine.begin() as connection:
        for name, sql_type in additions.items():
            if name not in existing:
                connection.execute(text(f"ALTER TABLE candidate_flows ADD COLUMN {name} {sql_type}"))


migrate_candidate_flow_otp_columns()


def format_whatsapp_number(phone_number: str) -> str:
    number = phone_number.strip()
    if number.lower().startswith("whatsapp:"):
        number = number[len("whatsapp:"):].strip()
    if not re.fullmatch(r"\+[1-9]\d{7,14}", number):
        raise HTTPException(
            status_code=422,
            detail="Phone numbers must use international format, for example +919876543210."
        )
    return f"whatsapp:{number}"


def require_flow(
    authorization: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
) -> models.CandidateFlow:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="A candidate session token is required.")
    token = authorization.split(" ", 1)[1].strip()
    flow = db.query(models.CandidateFlow).filter_by(session_token=token).first()
    if not flow or flow.created_at < datetime.utcnow() - timedelta(hours=24):
        raise HTTPException(status_code=401, detail="This assessment link has expired. Start again.")
    if flow.status in {"otp_pending", "declined"}:
        raise HTTPException(status_code=403, detail="This candidate flow cannot continue.")
    return flow


@app.get("/")
def home():
    return {"message": "WhatsApp Integration Backend is running!"}


@app.get("/candidates")
def get_candidates(db: Session = Depends(get_db)):
    return db.query(models.Candidate).all()


@app.post("/candidates")
def create_candidate(candidate: CandidateCreate, db: Session = Depends(get_db)):
    new_candidate = models.Candidate(name=candidate.name, phone_number=candidate.phone_number)
    db.add(new_candidate)
    db.commit()
    db.refresh(new_candidate)
    return new_candidate


@app.post("/candidate-flow/start")
def start_candidate_flow(data: CandidateFlowStart, db: Session = Depends(get_db)):
    candidate_name = data.name.strip()
    if not candidate_name:
        raise HTTPException(status_code=422, detail="Candidate name cannot be empty.")
    phone = format_whatsapp_number(data.phone_number).removeprefix("whatsapp:")
    if not meta_access_token or not meta_phone_number_id:
        raise HTTPException(status_code=503, detail="Configure Meta WhatsApp Cloud API credentials in backend/.env first.")
    recent = (
        db.query(models.CandidateFlow)
        .filter_by(phone_number=phone, status="otp_pending")
        .order_by(models.CandidateFlow.created_at.desc())
        .first()
    )
    if recent and recent.created_at > datetime.utcnow() - timedelta(seconds=60):
        raise HTTPException(status_code=429, detail="Please wait 60 seconds before requesting another code.")
    candidate = db.query(models.Candidate).filter_by(phone_number=phone).first()
    if candidate is None:
        candidate = models.Candidate(name=candidate_name, phone_number=phone)
        db.add(candidate)
        db.flush()
    else:
        candidate.name = candidate_name

    otp = f"{secrets.randbelow(1_000_000):06d}"
    flow = models.CandidateFlow(
        candidate_id=candidate.id,
        phone_number=phone,
        status="otp_pending",
        created_at=datetime.utcnow(),
        otp_hash=hash_otp(phone, otp),
        otp_expires_at=datetime.utcnow() + timedelta(minutes=5),
        otp_attempts=0,
    )
    db.add(flow)
    db.commit()
    try:
        result = send_cloud_api_message({
            "to": phone,
            "type": "template",
            "template": {
                "name": meta_otp_template_name,
                "language": {"code": meta_otp_template_language},
                "components": [
                    {"type": "body", "parameters": [{"type": "text", "text": otp}]},
                    {"type": "button", "sub_type": "url", "index": "0", "parameters": [{"type": "text", "text": otp}]},
                ],
            },
        })
    except HTTPException:
        db.delete(flow)
        db.commit()
        raise
    return {"status": "sent", "message": "Verification code sent on WhatsApp.", "message_id": result.get("messages", [{}])[0].get("id")}


@app.post("/candidate-flow/verify")
def verify_candidate_flow(data: CandidateFlowVerify, db: Session = Depends(get_db)):
    phone = format_whatsapp_number(data.phone_number).removeprefix("whatsapp:")
    flow = (
        db.query(models.CandidateFlow)
        .filter_by(phone_number=phone, status="otp_pending")
        .order_by(models.CandidateFlow.created_at.desc())
        .first()
    )
    if not flow or not flow.otp_expires_at or flow.otp_expires_at < datetime.utcnow():
        raise HTTPException(status_code=400, detail="Request a new verification code and try again.")
    if flow.otp_attempts >= 5:
        raise HTTPException(status_code=429, detail="Too many incorrect codes. Request a new code.")
    flow.otp_attempts += 1
    if not flow.otp_hash or not hmac.compare_digest(flow.otp_hash, hash_otp(phone, data.code.strip())):
        db.commit()
        raise HTTPException(status_code=400, detail="That verification code is incorrect or expired.")
    flow.otp_hash = None
    flow.otp_expires_at = None
    flow.session_token = secrets.token_urlsafe(48)
    flow.status = "language_pending"
    flow.updated_at = datetime.utcnow()
    db.commit()
    return {"session_token": flow.session_token, "status": flow.status}


@app.post("/candidate-flow/language")
def set_candidate_language(data: CandidateFlowLanguage, flow: models.CandidateFlow = Depends(require_flow), db: Session = Depends(get_db)):
    if data.language not in {"en", "hi"}:
        raise HTTPException(status_code=422, detail="Supported languages are English and Hindi.")
    flow.language = data.language
    flow.status = "language_selected"
    db.commit()
    return {"status": flow.status, "language": flow.language}


@app.post("/candidate-flow/interest")
def set_candidate_interest(data: CandidateFlowInterest, flow: models.CandidateFlow = Depends(require_flow), db: Session = Depends(get_db)):
    if flow.status not in {"language_selected", "job_shown"}:
        raise HTTPException(status_code=409, detail="Choose a language before responding to the job invitation.")
    flow.interested = data.interested
    if not data.interested:
        flow.status = "declined"
        db.commit()
        return {"status": flow.status, "message": "Thanks for letting us know."}

    flow.status = "permissions_pending"
    db.commit()
    assessment_url = f"{frontend_url}/?token={quote(flow.session_token or '')}"
    candidate = db.query(models.Candidate).filter_by(id=flow.candidate_id).first()
    candidate_name = candidate.name if candidate else "Candidate"
    whatsapp_sent = False
    send_error = None
    try:
        result = send_cloud_api_message({
            "to": flow.phone_number,
            "type": "template",
            "template": {
                "name": meta_assessment_template_name,
                "language": {"code": meta_assessment_template_language},
                "components": [{"type": "body", "parameters": [
                    {"type": "text", "text": candidate_name},
                    {"type": "text", "text": assessment_url},
                ]}],
            },
        })
        whatsapp_sent = True
    except HTTPException as error:
        send_error = getattr(error, "msg", None) or getattr(error, "detail", None) or str(error)
    return {
        "status": flow.status,
        "assessment_url": assessment_url,
        "whatsapp_sent": whatsapp_sent,
        "whatsapp_error": send_error,
        "message": "Your assessment link is ready.",
    }


@app.post("/candidate-flow/consent")
def confirm_candidate_consent(data: CandidateFlowConsent, flow: models.CandidateFlow = Depends(require_flow), db: Session = Depends(get_db)):
    if flow.status != "permissions_pending":
        raise HTTPException(status_code=409, detail="The assessment is not ready for permissions yet.")
    if not data.accepted:
        raise HTTPException(status_code=400, detail="Please accept the assessment permissions to continue.")
    flow.consent_given = True
    flow.status = "assessment_pending"
    db.commit()
    return {"status": flow.status}


QUESTIONS = [
    {
        "en": {"prompt": "You need to pack 24 items into boxes that hold 6 items each. How many boxes do you need?", "options": ["3", "4", "5", "6"]},
        "hi": {"prompt": "24 वस्तुओं को ऐसे डिब्बों में रखना है जिनमें 6 वस्तुएँ आती हैं। कितने डिब्बे चाहिए?", "options": ["3", "4", "5", "6"]},
        "answer": 1,
    },
    {
        "en": {"prompt": "A label says ‘Handle with care’. What should you do with the package?", "options": ["Drop it in the bin", "Handle it gently", "Open it", "Stack heavy items on it"]},
        "hi": {"prompt": "पैकेज पर ‘ध्यान से संभालें’ लिखा है। आपको क्या करना चाहिए?", "options": ["इसे डिब्बे में फेंक दें", "इसे सावधानी से संभालें", "इसे खोलें", "इसके ऊपर भारी सामान रखें"]},
        "answer": 1,
    },
    {
        "en": {"prompt": "The item count does not match the order sheet. What is the best next step?", "options": ["Ignore the difference", "Record it and tell the supervisor", "Change the sheet yourself", "Send the order anyway"]},
        "hi": {"prompt": "सामान की गिनती ऑर्डर शीट से मेल नहीं खाती। सबसे अच्छा अगला कदम क्या है?", "options": ["अंतर को अनदेखा करें", "इसे दर्ज करके सुपरवाइज़र को बताएं", "शीट खुद बदल दें", "ऑर्डर वैसे ही भेज दें"]},
        "answer": 1,
    },
    {
        "en": {"prompt": "You have 15 minutes to pack 30 items. At an even pace, how many items should you pack every 5 minutes?", "options": ["5", "10", "15", "20"]},
        "hi": {"prompt": "30 वस्तुओं को पैक करने के लिए 15 मिनट हैं। समान गति से हर 5 मिनट में कितनी वस्तुएँ पैक करनी चाहिए?", "options": ["5", "10", "15", "20"]},
        "answer": 1,
    },
    {
        "en": {"prompt": "A coworker is lifting a heavy box with an unsafe posture. What should you do?", "options": ["Say nothing", "Ask them to lift safely and get help if needed", "Pull the box quickly", "Leave it in the walkway"]},
        "hi": {"prompt": "एक सहकर्मी भारी डिब्बा गलत तरीके से उठा रहा है। आपको क्या करना चाहिए?", "options": ["कुछ न कहें", "सुरक्षित तरीके से उठाने को कहें और ज़रूरत पर मदद लें", "डिब्बे को तेज़ी से खींचें", "इसे रास्ते में छोड़ दें"]},
        "answer": 1,
    },
]


@app.get("/candidate-flow/session")
def candidate_session(flow: models.CandidateFlow = Depends(require_flow), db: Session = Depends(get_db)):
    candidate = db.query(models.Candidate).filter_by(id=flow.candidate_id).first()
    return {
        "status": flow.status,
        "language": flow.language,
        "interested": flow.interested,
        "consent_given": flow.consent_given,
        "candidate_name": candidate.name if candidate else "Candidate",
        "score": flow.score,
        "role": {"title": job_role_name, "location": "Coimbatore, Tamil Nadu", "salary": "₹20,000 – ₹25,000 / month", "shift": "Day shift"},
    }


@app.get("/candidate-flow/questions")
def get_assessment_questions(flow: models.CandidateFlow = Depends(require_flow), db: Session = Depends(get_db)):
    if not flow.consent_given or flow.status not in {"assessment_pending", "assessment_in_progress"}:
        raise HTTPException(status_code=403, detail="Complete the permission step before the assessment.")
    flow.status = "assessment_in_progress"
    db.commit()
    lang = flow.language if flow.language in {"en", "hi"} else "en"
    return {"questions": [{"id": index + 1, "prompt": item[lang]["prompt"], "options": item[lang]["options"]} for index, item in enumerate(QUESTIONS)]}


@app.post("/candidate-flow/submit")
def submit_assessment(data: AssessmentSubmission, flow: models.CandidateFlow = Depends(require_flow), db: Session = Depends(get_db)):
    if flow.status != "assessment_in_progress":
        raise HTTPException(status_code=409, detail="Start the assessment before submitting answers.")
    if any(answer not in range(4) for answer in data.answers):
        raise HTTPException(status_code=422, detail="Each answer must be an option from 0 to 3.")
    score = sum(answer == question["answer"] for answer, question in zip(data.answers, QUESTIONS))
    flow.answers_json = json.dumps(data.answers)
    flow.score = score
    flow.status = "completed"
    db.commit()
    return {"status": flow.status, "score": score, "total": len(QUESTIONS), "message": "Thank you. Your assessment has been submitted."}


@app.post("/send-whatsapp")
def send_whatsapp(data: WhatsAppMessage):
    to_number = format_whatsapp_number(data.to).removeprefix("whatsapp:")
    if not data.message.strip():
        raise HTTPException(status_code=422, detail="Message cannot be empty.")
    result = send_cloud_api_message({"to": to_number, "type": "text", "text": {"body": data.message.strip()}})
    return {"status": "Message accepted by Meta", "message_id": result.get("messages", [{}])[0].get("id")}


@app.post("/send-whatsapp-template")
def send_whatsapp_template(data: WhatsAppTemplateMessage):
    to_number = format_whatsapp_number(data.to).removeprefix("whatsapp:")
    candidate_name = data.candidate_name.strip()
    if not candidate_name:
        raise HTTPException(status_code=422, detail="candidate_name cannot be empty.")
    result = send_cloud_api_message({
        "to": to_number,
        "type": "template",
        "template": {
            "name": meta_assessment_template_name,
            "language": {"code": meta_assessment_template_language},
            "components": [{"type": "body", "parameters": [{"type": "text", "text": candidate_name}, {"type": "text", "text": ""}]}],
        },
    })
    return {"status": "Template message accepted by Meta", "message_id": result.get("messages", [{}])[0].get("id")}


@app.get("/messages/{message_sid}/status")
def get_twilio_message_status(message_sid: str):
    raise HTTPException(status_code=410, detail="Meta Cloud API message status is delivered through a webhook; this Twilio status endpoint is no longer available.")
