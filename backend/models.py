from datetime import datetime
from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String, Text
from database import Base


class Candidate(Base):
    __tablename__ = "candidates"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, index=True)
    phone_number = Column(String, index=True)


class CandidateFlow(Base):
    __tablename__ = "candidate_flows"

    id = Column(Integer, primary_key=True, index=True)
    candidate_id = Column(Integer, ForeignKey("candidates.id"), nullable=False, index=True)
    phone_number = Column(String, nullable=False, index=True)
    session_token = Column(String(96), unique=True, index=True, nullable=True)
    status = Column(String(32), nullable=False, default="otp_pending", index=True)
    language = Column(String(8), nullable=True)
    interested = Column(Boolean, nullable=True)
    consent_given = Column(Boolean, nullable=False, default=False)
    answers_json = Column(Text, nullable=True)
    score = Column(Integer, nullable=True)
    otp_hash = Column(String(64), nullable=True)
    otp_expires_at = Column(DateTime, nullable=True)
    otp_attempts = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow)
