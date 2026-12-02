"use client";

import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from "react";

const COUNTRIES = [
  { code: "+91", flag: "🇮🇳" }, { code: "+1", flag: "🇺🇸" }, { code: "+44", flag: "🇬🇧" },
  { code: "+971", flag: "🇦🇪" }, { code: "+65", flag: "🇸🇬" }, { code: "+61", flag: "🇦🇺" }, { code: "+49", flag: "🇩🇪" },
];
const RESEND_SECONDS = 30;

type View = "phone" | "otp" | "done";

export default function PhoneOtpFlow() {
  const [view, setView] = useState<View>("phone");
  const [cc, setCc] = useState("+91");
  const [num, setNum] = useState("");
  const [phoneErr, setPhoneErr] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [digits, setDigits] = useState<string[]>(Array(6).fill(""));
  const [otpMsg, setOtpMsg] = useState("");
  const [seconds, setSeconds] = useState(RESEND_SECONDS);
  const [verifying, setVerifying] = useState(false);
  const refs = useRef<(HTMLInputElement | null)[]>([]);

  const code = digits.join("");

  // Resend countdown
  useEffect(() => {
    if (view !== "otp" || seconds <= 0) return;
    const t = setTimeout(() => setSeconds((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [view, seconds]);

  const focusDigit = (i: number) => refs.current[i]?.focus();

  function sendCode(e: FormEvent) {
    e.preventDefault();
    const raw = num.replace(/\D/g, "");
    const ok = cc === "+91" ? /^[6-9]\d{9}$/.test(raw) : raw.length >= 7 && raw.length <= 12;
    if (!ok) {
      setPhoneErr(cc === "+91" ? "Enter a valid 10-digit Indian mobile number." : "Enter a valid mobile number.");
      return;
    }
    // TODO: call your backend here to send the WhatsApp OTP
    setSentTo(`${cc} ${raw.slice(0, 2)}•••••${raw.slice(-3)}`);
    setDigits(Array(6).fill(""));
    setOtpMsg("");
    setSeconds(RESEND_SECONDS);
    setView("otp");
    setTimeout(() => focusDigit(0), 0);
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
    if (e.key === "Enter" && code.length === 6) verify();
  }

  function onPaste(e: ClipboardEvent<HTMLInputElement>) {
    const t = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
    if (!t) return;
    e.preventDefault();
    setDigits(Array.from({ length: 6 }, (_, j) => t[j] ?? ""));
    focusDigit(Math.min(t.length, 5));
  }

  function resend() {
    // TODO: call your backend here to resend the OTP
    setDigits(Array(6).fill(""));
    setSeconds(RESEND_SECONDS);
    setOtpMsg("A new code is on its way.");
    focusDigit(0);
  }

  function verify() {
    if (code.length !== 6 || verifying) return;
    setVerifying(true);
    // TODO: replace with a real verification call; this prototype accepts any 6 digits
    setTimeout(() => {
      setVerifying(false);
      setView("done");
    }, 800);
  }

  return (
    <>
      {view === "phone" && (
        <section className="view on" aria-labelledby="hint">
          <form className={`phone${phoneErr ? " bad" : ""}`} onSubmit={sendCode} noValidate>
            <select value={cc} onChange={(e) => setCc(e.target.value)} aria-label="Country code">
              {COUNTRIES.map((c) => (
                <option key={c.code} value={c.code}>{c.flag} {c.code}</option>
              ))}
            </select>
            <input
              type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={14}
              placeholder="WhatsApp number" aria-label="Mobile number" value={num}
              onChange={(e) => { setNum(e.target.value.replace(/[^\d ]/g, "")); setPhoneErr(""); }}
            />
            <button className="cta" type="submit">Experience it yourself</button>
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
            <button className="cta" disabled={code.length !== 6 || verifying} onClick={verify}>
              {verifying ? "Verifying…" : "Verify & continue"}
            </button>
            <div className="row">
              <span>{seconds > 0 ? `Resend in ${seconds}s` : "Didn’t get it?"}</span>
              <button type="button" disabled={seconds > 0} onClick={resend}>Resend OTP</button>
            </div>
          </div>
        </section>
      )}

      {view === "done" && (
        <section className="view on" aria-live="polite">
          <div className="otp-card">
            <div className="ok" aria-hidden="true">✓</div>
            <h2>You’re verified</h2>
            <p>Your sample assessment is starting on WhatsApp now. You’ll see a real task, an AI interview and the integrity report.</p>
            <button className="cta" onClick={() => { setNum(""); setView("phone"); }}>Back to home</button>
          </div>
        </section>
      )}
    </>
  );
}
