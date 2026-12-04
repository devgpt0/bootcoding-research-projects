"use client";

import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import Chat from "@/components/Chat";

const COUNTRIES = [
  { code: "+91", flag: "🇮🇳" }, { code: "+1", flag: "🇺🇸" }, { code: "+44", flag: "🇬🇧" },
  { code: "+971", flag: "🇦🇪" }, { code: "+65", flag: "🇸🇬" }, { code: "+61", flag: "🇦🇺" }, { code: "+49", flag: "🇩🇪" },
];
const RESEND_SECONDS = 30;
const API_URL = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, "");
const WHATSAPP_NUMBER = process.env.NEXT_PUBLIC_WHATSAPP_NUMBER?.replace(/\D/g, "") ?? "";
const WHATSAPP_URL = /^\d{8,15}$/.test(WHATSAPP_NUMBER)
  ? `https://wa.me/${WHATSAPP_NUMBER}?text=START`
  : null;

<<<<<<< Updated upstream
type View = "phone" | "otp" | "interview";
=======
type View = "phone" | "otp" | "waiting" | "done" | "declined";
type CandidateStatus = {
  stage: string;
  currentQ?: number;
  totalQuestions?: number;
  answers?: unknown[];
};
type StartResponse = { phone: string; message: string; expiresInSeconds: number };
type VerifyResponse = { verified: boolean; stage: string };

function messageFromPayload(payload: unknown, fallback: string) {
  if (typeof payload !== "object" || payload === null || !("message" in payload)) return fallback;
  const message = payload.message;
  if (typeof message === "string" && message.trim()) return message;
  if (Array.isArray(message) && message.length) return message.map(String).join(", ");
  return fallback;
}

async function api<T>(path: string, body?: unknown): Promise<T> {
  if (!API_URL) throw new Error("NEXT_PUBLIC_API_URL is not configured.");

  const response = await fetch(`${API_URL}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(messageFromPayload(payload, `Request failed (${response.status}).`));
  return payload as T;
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

function stageProgress(stage: string) {
  if (stage === "DONE") return 4;
  if (stage === "LINK_SENT" || stage === "QUESTIONS" || stage === "ASSESSMENT") return 3;
  if (stage === "INVITED") return 2;
  return 1;
}

function stageDescription(stage: string) {
  if (stage === "INVITED") return "Reply to the invitation in WhatsApp to continue.";
  if (stage === "LINK_SENT") return "You accepted the invitation. Continue from the WhatsApp message.";
  if (stage === "QUESTIONS" || stage === "ASSESSMENT") return "Your assessment is in progress.";
  return "Waiting for your WhatsApp activity. This page refreshes automatically.";
}
>>>>>>> Stashed changes

export default function PhoneOtpFlow() {
  const [view, setView] = useState<View>("phone");
  const [cc, setCc] = useState("+91");
  const [name, setName] = useState("");
  const [num, setNum] = useState("");
  const [phoneErr, setPhoneErr] = useState("");
  const [submittedPhone, setSubmittedPhone] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [digits, setDigits] = useState<string[]>(Array(6).fill(""));
  const [otpMsg, setOtpMsg] = useState("");
  const [seconds, setSeconds] = useState(RESEND_SECONDS);
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
<<<<<<< Updated upstream
  const [mounted, setMounted] = useState(false);
=======
  const [sessionStatus, setSessionStatus] = useState<CandidateStatus | null>(null);
  const [pollError, setPollError] = useState("");
>>>>>>> Stashed changes
  const refs = useRef<(HTMLInputElement | null)[]>([]);

  const code = digits.join("");

<<<<<<< Updated upstream
  useEffect(() => setMounted(true), []);

  // Resend countdown
=======
>>>>>>> Stashed changes
  useEffect(() => {
    if (view !== "otp" || seconds <= 0) return;
    const timer = setTimeout(() => setSeconds((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [view, seconds]);

  useEffect(() => {
    if (view !== "waiting" || !submittedPhone) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function pollSession() {
      try {
        const status = await api<CandidateStatus>(`/candidate-flow/session?phone=${encodeURIComponent(submittedPhone)}`);
        if (cancelled) return;
        setSessionStatus(status);
        setPollError("");
        if (status.stage === "DONE") {
          setView("done");
          return;
        }
        if (status.stage === "DECLINED") {
          setView("declined");
          return;
        }
      } catch (error) {
        if (!cancelled) setPollError(errorText(error));
      }

      if (!cancelled) timer = setTimeout(pollSession, 3000);
    }

    void pollSession();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [view, submittedPhone]);

  const focusDigit = (index: number) => refs.current[index]?.focus();

  async function requestOtp(phone: string, displayPhone: string) {
    setSending(true);
    setPhoneErr("");
    setOtpMsg("");
    try {
      await api<StartResponse>("/candidate-flow/start", { name: name.trim(), phone });
      setSubmittedPhone(phone);
      setSentTo(displayPhone);
      setDigits(Array(6).fill(""));
      setSeconds(RESEND_SECONDS);
      setSessionStatus(null);
      setPollError("");
      setView("otp");
      setTimeout(() => focusDigit(0), 0);
    } catch (error) {
      const message = errorText(error);
      if (view === "otp") {
        setOtpMsg(message);
        if (/wait.*30 seconds/i.test(message)) setSeconds(RESEND_SECONDS);
      } else {
        setPhoneErr(message);
      }
    } finally {
      setSending(false);
    }
  }

  async function sendCode(event: FormEvent) {
    event.preventDefault();
    const raw = num.replace(/\D/g, "");
    if (!name.trim()) {
      setPhoneErr("Enter your name.");
      return;
    }
    const valid = cc === "+91" ? /^[6-9]\d{9}$/.test(raw) : raw.length >= 7 && raw.length <= 12;
    if (!valid) {
      setPhoneErr(cc === "+91" ? "Enter a valid 10-digit Indian mobile number." : "Enter a valid mobile number.");
      return;
    }

    const phone = cc === "+91" ? raw : `${cc}${raw}`;
    const displayPhone = `${cc} ${raw.slice(0, 2)}•••••${raw.slice(-3)}`;
    await requestOtp(phone, displayPhone);
  }

  function onDigit(index: number, value: string) {
    const digit = value.replace(/\D/g, "").slice(-1);
    setDigits((previous) => previous.map((item, current) => (current === index ? digit : item)));
    setOtpMsg("");
    if (digit && index < 5) focusDigit(index + 1);
  }

  function onKey(index: number, event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Backspace" && !digits[index] && index > 0) {
      setDigits((previous) => previous.map((item, current) => (current === index - 1 ? "" : item)));
      focusDigit(index - 1);
    }
    if (event.key === "ArrowLeft" && index > 0) focusDigit(index - 1);
    if (event.key === "ArrowRight" && index < 5) focusDigit(index + 1);
    if (event.key === "Enter" && code.length === 6) void verify();
  }

  function onPaste(event: ClipboardEvent<HTMLInputElement>) {
    const pasted = event.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
    if (!pasted) return;
    event.preventDefault();
    setDigits(Array.from({ length: 6 }, (_, index) => pasted[index] ?? ""));
    focusDigit(Math.min(pasted.length, 5));
  }

  async function resend() {
    if (seconds > 0 || sending || !submittedPhone) return;
    await requestOtp(submittedPhone, sentTo);
  }

  async function verify() {
    if (code.length !== 6 || verifying || !submittedPhone) return;
    setVerifying(true);
    setOtpMsg("");
    try {
      const result = await api<VerifyResponse>("/candidate-flow/verify", { phone: submittedPhone, otp: code });
      if (!result.verified) throw new Error("The code could not be verified. Please try again.");
      setSessionStatus({ stage: result.stage || "INVITED" });
      setView("waiting");
    } catch (error) {
      setOtpMsg(errorText(error));
    } finally {
      setVerifying(false);
<<<<<<< Updated upstream
      setView("interview");
    }, 800);
=======
    }
>>>>>>> Stashed changes
  }

  function resetFlow() {
    setName("");
    setNum("");
    setDigits(Array(6).fill(""));
    setSessionStatus(null);
    setPhoneErr("");
    setOtpMsg("");
    setPollError("");
    setView("phone");
  }

  const stage = sessionStatus?.stage ?? "INVITED";
  const progress = stageProgress(stage);
  const progressPercent = Math.round((progress / 4) * 100);

  return (
    <>
      {view === "phone" && (
        <section className="view on" aria-labelledby="hint">
          <form className={`phone${phoneErr ? " bad" : ""}`} onSubmit={sendCode} noValidate>
<<<<<<< HEAD
            <input
              className="name-input" type="text" autoComplete="name" placeholder="Your name"
              aria-label="Your name" value={name} onChange={(event) => { setName(event.target.value); setPhoneErr(""); }}
=======
            <select suppressHydrationWarning value={cc} onChange={(e) => setCc(e.target.value)} aria-label="Country code">
              {COUNTRIES.map((c) => (
                <option key={c.code} value={c.code}>{c.flag} {c.code}</option>
              ))}
            </select>
            <input
              suppressHydrationWarning type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={14}
              placeholder="WhatsApp number" aria-label="Mobile number" value={num}
              onChange={(e) => { setNum(e.target.value.replace(/[^\d ]/g, "")); setPhoneErr(""); }}
>>>>>>> 5d6b276558b3edcb679933e44ef45cd4cf64fca7
            />
            <div className="phone-number">
              <select value={cc} onChange={(event) => setCc(event.target.value)} aria-label="Country code">
                {COUNTRIES.map((country) => (
                  <option key={country.code} value={country.code}>{country.flag} {country.code}</option>
                ))}
              </select>
              <input
                type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={14}
                placeholder="WhatsApp number" aria-label="WhatsApp number" value={num}
                onChange={(event) => { setNum(event.target.value.replace(/[^\d ]/g, "")); setPhoneErr(""); }}
              />
            </div>
            <button className="cta" type="submit" disabled={sending}>
              {sending ? "Sending code…" : "Experience it yourself"}
            </button>
          </form>
          <p className="err" role="alert">{phoneErr}</p>
          <p className="hint" id="hint">We’ll send a 6-digit code on WhatsApp. No spam, ever.</p>
        </section>
      )}

      {view === "otp" && (
        <section className="view on" aria-labelledby="otpTitle">
          <div className="otp-card">
            <div className="wa" aria-hidden="true">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 21l2.1-5.4A8.4 8.4 0 1 1 21 11.5z" />
                <path d="M9 9.5c.3 2 2.5 4.2 5 5l1.3-1.3-2-1-.8.8c-.8-.4-1.6-1.2-2-2l.8-.8-1-2z" />
              </svg>
            </div>
            <h2 id="otpTitle">Enter your verification code</h2>
            <p>
              Enter the 6-digit code sent to <b>{sentTo}</b>.{" "}
              <button type="button" className="link" onClick={() => setView("phone")}>Change</button>
            </p>
            <div className="digits" role="group" aria-label="Six-digit code">
              {digits.map((digit, index) => (
                <input
                  key={index} ref={(element) => { refs.current[index] = element; }}
                  type="text" inputMode="numeric" maxLength={1} value={digit}
                  autoComplete={index === 0 ? "one-time-code" : "off"} aria-label={`Digit ${index + 1}`}
                  onChange={(event) => onDigit(index, event.target.value)}
                  onKeyDown={(event) => onKey(index, event)} onPaste={onPaste}
                />
              ))}
            </div>
            <p className="err otp-msg" role="alert">{otpMsg}</p>
            <button className="cta" disabled={code.length !== 6 || verifying} onClick={() => void verify()}>
              {verifying ? "Verifying…" : "Verify & continue"}
            </button>
            <div className="row">
              <span>{seconds > 0 ? `Resend available in ${seconds}s` : "Didn’t get it?"}</span>
              <button type="button" disabled={seconds > 0 || sending} onClick={() => void resend()}>
                {sending ? "Sending…" : "Resend code"}
              </button>
            </div>
          </div>
        </section>
      )}
<<<<<<< Updated upstream
      {view === "interview" && mounted && createPortal(
        <Chat key="verified-interview" startFresh />,
        document.body,
=======

      {view === "waiting" && (
        <section className="view on" aria-live="polite">
          <div className="otp-card">
            <div className="wa" aria-hidden="true">…</div>
            <h2>Check your WhatsApp to continue</h2>
            <p>{stageDescription(stage)}</p>
            <div className="stage-progress">
              <div className="stage-track" role="progressbar" aria-label="Candidate flow progress" aria-valuemin={0} aria-valuemax={4} aria-valuenow={progress}>
                <span style={{ width: `${progressPercent}%` }} />
              </div>
              <p>Stage: <b>{stage.replace(/_/g, " ")}</b> · {progress} of 4</p>
              {sessionStatus?.totalQuestions !== undefined && (
                <p>{sessionStatus.currentQ ?? 0} of {sessionStatus.totalQuestions} questions</p>
              )}
            </div>
            {WHATSAPP_URL ? (
              <a className="cta whatsapp-cta" href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
                Continue on WhatsApp
              </a>
            ) : (
              <p className="err" role="alert">NEXT_PUBLIC_WHATSAPP_NUMBER must be configured with a country code and digits only.</p>
            )}
            <p className="hint">Tap send on the pre-filled message START, and the next steps will arrive on WhatsApp.</p>
            {pollError && <p className="err" role="alert">Status refresh failed: {pollError}</p>}
          </div>
        </section>
      )}

      {view === "done" && (
        <section className="view on" aria-live="polite">
          <div className="otp-card">
            <div className="ok" aria-hidden="true">✓</div>
            <h2>Assessment complete</h2>
            <p>Thanks for completing the candidate flow. Your status is now complete.</p>
            <button className="cta" onClick={resetFlow}>Back to home</button>
          </div>
        </section>
      )}

      {view === "declined" && (
        <section className="view on" aria-live="polite">
          <div className="otp-card">
            <h2>Invitation declined</h2>
            <p>Thanks for letting us know. You can close this page.</p>
            <button className="cta" onClick={resetFlow}>Back to home</button>
          </div>
        </section>
>>>>>>> Stashed changes
      )}
    </>
  );
}
