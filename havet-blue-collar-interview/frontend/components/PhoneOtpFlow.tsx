"use client";

import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import Chat from "@/components/Chat";
import { COMPANY, INTERVIEW } from "@/lib/config";

const COUNTRIES = [
  { code: "+91", flag: "🇮🇳" }, { code: "+1", flag: "🇺🇸" }, { code: "+44", flag: "🇬🇧" },
  { code: "+971", flag: "🇦🇪" }, { code: "+65", flag: "🇸🇬" }, { code: "+61", flag: "🇦🇺" }, { code: "+49", flag: "🇩🇪" },
];
const RESEND_SECONDS = 30;
const API_URL = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, "");

type View = "phone" | "otp" | "interview";
type LinkStatus = "loading" | "ready" | "expired" | "error";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function responseMessage(payload: unknown, fallback: string) {
  if (!isRecord(payload)) return fallback;
  const message = "detail" in payload ? payload.detail : payload.message;
  if (typeof message === "string" && message.trim()) return message;
  if (Array.isArray(message) && message.length) {
    return message
      .map((item) => isRecord(item) && typeof item.msg === "string" ? item.msg : String(item))
      .join(", ");
  }
  return fallback;
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

function getApiUrl() {
  if (!API_URL) throw new Error("NEXT_PUBLIC_API_URL is not configured.");

  const url = new URL(API_URL);
  const browserHost = window.location.hostname;
  if (
    (url.hostname === "localhost" || url.hostname === "127.0.0.1") &&
    browserHost !== "localhost" &&
    browserHost !== "127.0.0.1"
  ) {
    url.hostname = browserHost;
  }
  return url.toString().replace(/\/+$/, "");
}

async function postJson(path: string, body: Record<string, string>) {
  const apiUrl = getApiUrl();

  let response: Response;
  try {
    response = await fetch(`${apiUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(`Could not connect to the backend at ${apiUrl}. Check that it is running and allows this frontend origin.`);
  }

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(responseMessage(payload, `Backend request failed (${response.status}).`));
  }
  if (!isRecord(payload)) throw new Error("The backend returned an invalid response.");
  return payload;
}

export default function PhoneOtpFlow({ sessionToken }: { sessionToken?: string }) {
  const [view, setView] = useState<View>(sessionToken !== undefined ? "interview" : "phone");
  const [cc, setCc] = useState("+91");
  const [num, setNum] = useState("");
  const [phoneErr, setPhoneErr] = useState("");
  const [linkErr, setLinkErr] = useState("");
  const [linkStatus, setLinkStatus] = useState<LinkStatus>(
    sessionToken !== undefined ? "loading" : "ready",
  );
  const [submittedPhone, setSubmittedPhone] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [digits, setDigits] = useState<string[]>(Array(6).fill(""));
  const [otpMsg, setOtpMsg] = useState("");
  const [seconds, setSeconds] = useState(RESEND_SECONDS);
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verifiedSessionToken, setVerifiedSessionToken] = useState<string>();
  const [mounted, setMounted] = useState(false);
  const refs = useRef<(HTMLInputElement | null)[]>([]);

  const code = digits.join("");

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (sessionToken === undefined) return;
    let active = true;
    const controller = new AbortController();
    let storageError = false;

    try {
      window.sessionStorage.setItem("candidate_session_token", sessionToken);
    } catch {
      storageError = true;
    }

    void (async () => {
      try {
        const response = await fetch(`${getApiUrl()}/candidate-flow/session`, {
          headers: { Authorization: `Bearer ${sessionToken}` },
          cache: "no-store",
          signal: controller.signal,
        });
        const payload: unknown = await response.json().catch(() => null);
        if (response.status === 401 || response.status === 403) {
          if (active) {
            setLinkErr("This link has expired. Please request a new invitation.");
            setLinkStatus("expired");
          }
          return;
        }
        if (!response.ok) {
          throw new Error(responseMessage(payload, "This interview link is invalid or expired."));
        }
        if (!isRecord(payload)) {
          throw new Error("The backend returned an invalid session.");
        }
        if (active) {
          if (storageError) {
            setLinkErr("Your browser could not save this invitation for refresh.");
            setLinkStatus("error");
          } else {
            setLinkStatus("ready");
          }
        }
      } catch (error) {
        if (active) {
          setLinkErr(errorText(error));
          setLinkStatus("error");
        }
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [sessionToken]);

  // Resend countdown
  useEffect(() => {
    if (view !== "otp" || seconds <= 0) return;
    const t = setTimeout(() => setSeconds((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [view, seconds]);

  const focusDigit = (i: number) => refs.current[i]?.focus();

  async function requestOtp(phone: string, displayPhone: string) {
    setSending(true);
    setPhoneErr("");
    setOtpMsg("");
    try {
      const result = await postJson("/candidate-flow/start", {
        phone,
        role: INTERVIEW.role,
        company: COMPANY,
      });
      if (typeof result.message !== "string") {
        throw new Error("The backend did not confirm that an OTP was sent.");
      }
      setSubmittedPhone(phone);
      setSentTo(displayPhone);
      setDigits(Array(6).fill(""));
      setSeconds(RESEND_SECONDS);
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

  async function sendCode(e: FormEvent) {
    e.preventDefault();
    setPhoneErr("");
    const raw = num.replace(/\D/g, "");
    const ok = cc === "+91" ? /^[6-9]\d{9}$/.test(raw) : raw.length >= 7 && raw.length <= 12;
    if (!ok) {
      setPhoneErr(cc === "+91" ? "Enter a valid 10-digit Indian mobile number." : "Enter a valid mobile number.");
      return;
    }
    const phone = `${cc}${raw}`;
    const displayPhone = `${cc} ${raw.slice(0, 2)}•••••${raw.slice(-3)}`;
    await requestOtp(phone, displayPhone);
  }

  function onDigit(i: number, v: string) {
    const d = v.replace(/\D/g, "").slice(-1);
    setDigits((prev) => prev.map((x, j) => (j === i ? d : x)));
    setOtpMsg("");
    if (d && i < 5) focusDigit(i + 1);
  }

  function onKey(i: number, e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Backspace" && !digits[i] && i > 0) {
      setDigits((prev) => prev.map((x, j) => (j === i - 1 ? "" : x)));
      focusDigit(i - 1);
    }
    if (e.key === "ArrowLeft" && i > 0) focusDigit(i - 1);
    if (e.key === "ArrowRight" && i < 5) focusDigit(i + 1);
    if (e.key === "Enter" && code.length === 6) void verify();
  }

  function onPaste(e: ClipboardEvent<HTMLInputElement>) {
    const t = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
    if (!t) return;
    e.preventDefault();
    setDigits(Array.from({ length: 6 }, (_, j) => t[j] ?? ""));
    focusDigit(Math.min(t.length, 5));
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
      const result = await postJson("/candidate-flow/verify", { phone: submittedPhone, otp: code });
      if (result.verified !== true) throw new Error("The backend did not confirm the verification.");
      if (typeof result.session_token !== "string") throw new Error("The backend did not return a verified session.");
      setVerifiedSessionToken(result.session_token);
      try { window.sessionStorage.setItem("candidate_session_token", result.session_token); } catch {}
      setView("interview");
    } catch (error) {
      setOtpMsg(errorText(error));
    } finally {
      setVerifying(false);
    }
  }

  if (sessionToken !== undefined) {
    return (
      <Chat
        key="whatsapp-interview"
        startFresh
        linkStatus={linkStatus}
        linkError={linkErr}
        autoStart
      />
    );
  }

  return (
    <>
      {view === "phone" && (
        <section className="view on" aria-labelledby="hint">
          <form className={`phone${phoneErr ? " bad" : ""}`} onSubmit={sendCode} noValidate>
            <select suppressHydrationWarning value={cc} onChange={(e) => setCc(e.target.value)} aria-label="Country code">
              {COUNTRIES.map((c) => (
                <option key={c.code} value={c.code}>{c.flag} {c.code}</option>
              ))}
            </select>
            <input
              suppressHydrationWarning type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={14}
              placeholder="WhatsApp number" aria-label="Mobile number" value={num}
              onChange={(e) => { setNum(e.target.value.replace(/[^\d ]/g, "")); setPhoneErr(""); }}
            />
            <button suppressHydrationWarning className="cta" type="submit" disabled={sending}>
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
            <h2 id="otpTitle">Check WhatsApp</h2>
            <p>
              Enter the 6-digit code we sent to <b>{sentTo}</b>.{" "}
              <button type="button" className="link" onClick={() => setView("phone")}>Change</button>
            </p>
            <div className="digits" role="group" aria-label="Six-digit code">
              {digits.map((d, i) => (
                <input
                  key={i} ref={(el) => { refs.current[i] = el; }}
                  type="text" inputMode="numeric" maxLength={1} value={d}
                  autoComplete={i === 0 ? "one-time-code" : "off"} aria-label={`Digit ${i + 1}`}
                  onChange={(e) => onDigit(i, e.target.value)}
                  onKeyDown={(e) => onKey(i, e)} onPaste={onPaste}
                />
              ))}
            </div>
            <p className="err otp-msg" role="alert">{otpMsg}</p>
            <button className="cta" disabled={code.length !== 6 || verifying} onClick={() => void verify()}>
              {verifying ? "Verifying…" : "Verify & continue"}
            </button>
            <div className="row">
              <span>{seconds > 0 ? `Resend in ${seconds}s` : "Didn’t get it?"}</span>
              <button type="button" disabled={seconds > 0 || sending} onClick={() => void resend()}>
                {sending ? "Sending…" : "Resend OTP"}
              </button>
            </div>
          </div>
        </section>
      )}
      {view === "interview" && mounted && createPortal(
        <Chat
          key="verified-interview"
          startFresh
          sessionToken={verifiedSessionToken}
        />,
        document.body,
      )}
    </>
  );
}
