"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";

type Step = "phone" | "otp" | "language" | "sound" | "job" | "resume" | "permissions" | "assessment" | "complete";
type Language = "en" | "hi";
type CandidateSession = {
  status: string;
  language: Language | null;
  interested: boolean | null;
  consent_given: boolean;
  candidate_name: string;
  role: { title: string; location: string; salary: string; shift: string };
  score: number | null;
};
type Question = { id: number; prompt: string; options: string[] };
type ApiError = { detail?: string };

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";
const strings = {
  en: {
    languagePrompt: "Hi! Which language would you like to continue in?",
    sound: "Before we start, let’s check your sound.",
    hear: "Yes, I can hear it",
    jobIntro: "Here’s the job you’re being considered for.",
    interested: "I’m interested",
    notNow: "No, not now",
    permissionTitle: "To record your answers, we need your camera, microphone and location.",
    permissionBody: "Please tap Allow when your phone asks. This sample uses text questions and does not access or store these device permissions.",
    allow: "Continue to assessment",
    questionLabel: "QUESTION",
    submit: "Submit assessment",
    thanks: "Thanks for completing the skill check!",
  },
  hi: {
    languagePrompt: "नमस्ते! आप किस भाषा में आगे बढ़ना चाहेंगे?",
    sound: "शुरू करने से पहले, आइए आपकी आवाज़ जाँच लें।",
    hear: "हाँ, मुझे आवाज़ सुनाई दे रही है",
    jobIntro: "यह वह नौकरी है जिसके लिए आपका चयन किया जा रहा है।",
    interested: "हाँ, मेरी रुचि है",
    notNow: "अभी नहीं",
    permissionTitle: "जवाब रिकॉर्ड करने के लिए कैमरा, माइक्रोफ़ोन और लोकेशन की ज़रूरत होती है।",
    permissionBody: "फ़ोन पूछे तो अनुमति दें। इस नमूना टेस्ट में लिखित सवाल हैं और ये अनुमतियाँ इस्तेमाल या सेव नहीं होतीं।",
    allow: "टेस्ट जारी रखें",
    questionLabel: "सवाल",
    submit: "टेस्ट जमा करें",
    thanks: "कौशल जाँच पूरी करने के लिए धन्यवाद!",
  },
};

async function api<T>(path: string, body?: unknown, token?: string): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const data = (await response.json().catch(() => ({}))) as T & ApiError;
  if (!response.ok) {
    const detail = data.detail;
    throw new Error(typeof detail === "string" ? detail : detail ? JSON.stringify(detail) : `Request failed (${response.status}).`);
  }
  return data;
}

export default function Home() {
  const [step, setStep] = useState<Step>("phone");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [token, setToken] = useState("");
  const [language, setLanguage] = useState<Language>("en");
  const [session, setSession] = useState<CandidateSession | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [answers, setAnswers] = useState<number[]>([]);
  const [score, setScore] = useState<number | null>(null);
  const [assessmentLink, setAssessmentLink] = useState("");
  const [messageStatus, setMessageStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [demoOtp, setDemoOtp] = useState("");
  const copy = strings[language];

  const stageNumber = useMemo(() => ({ phone: 0, otp: 0, language: 1, sound: 2, job: 3, resume: 3, permissions: 4, assessment: 5, complete: 6 }[step]), [step]);

  useEffect(() => {
    const url = new URL(window.location.href);
    const linkToken = url.searchParams.get("token");
    const savedToken = linkToken || sessionStorage.getItem("candidateFlowToken");
    if (!savedToken) return;
    setToken(savedToken);
    if (linkToken) {
      sessionStorage.setItem("candidateFlowToken", linkToken);
      window.history.replaceState({}, "", window.location.pathname);
    }
    api<CandidateSession>("/candidate-flow/session", undefined, savedToken)
      .then((current) => {
        setSession(current);
        if (current.language === "hi") setLanguage("hi");
        if (linkToken) setStep("resume");
        else if (current.status === "language_pending") setStep("language");
        else if (current.status === "language_selected") setStep("job");
        else if (current.status === "permissions_pending" || current.status === "assessment_pending" || current.status === "assessment_in_progress") setStep("permissions");
        else if (current.status === "completed") { setScore(current.score ?? 0); setStep("complete"); }
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  async function action(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await work(); } catch (e) { setError(e instanceof Error ? e.message : "Something went wrong. Please try again."); }
    finally { setBusy(false); }
  }

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await action(async () => {
      const result = await api<{ demo_otp?: string }>("/candidate-flow/start", { name: name.trim(), phone_number: phone.trim() });
      setDemoOtp(result.demo_otp ?? "");
      setStep("otp");
    });
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await action(async () => {
      const result = await api<{ session_token: string }>("/candidate-flow/verify", { phone_number: phone.trim(), code: code.trim() });
      setToken(result.session_token);
      sessionStorage.setItem("candidateFlowToken", result.session_token);
      setStep("language");
    });
  }

  async function chooseLanguage(value: Language) {
    await action(async () => {
      await api("/candidate-flow/language", { language: value }, token);
      setLanguage(value);
      setStep("sound");
    });
  }

  async function chooseInterest(interested: boolean) {
    await action(async () => {
      const result = await api<{ status: string; assessment_url?: string; whatsapp_sent?: boolean; whatsapp_error?: string; message?: string }>("/candidate-flow/interest", { interested }, token);
      if (!interested) { setStep("complete"); setScore(null); return; }
      setAssessmentLink(result.assessment_url ?? "");
      setMessageStatus(result.whatsapp_sent ? "The assessment link was sent on WhatsApp." : `Link ready. WhatsApp delivery needs configuration${result.whatsapp_error ? `: ${result.whatsapp_error}` : "."}`);
      setStep("resume");
    });
  }

  async function continueToAssessment() {
    await action(async () => {
      const current = await api<CandidateSession>("/candidate-flow/session", undefined, token);
      if (!current.consent_given) await api("/candidate-flow/consent", { accepted: true }, token);
      const result = await api<{ questions: Question[] }>("/candidate-flow/questions", undefined, token);
      setQuestions(result.questions);
      setAnswers(Array(result.questions.length).fill(-1));
      setStep("assessment");
    });
  }

  async function submitAssessment() {
    await action(async () => {
      if (answers.some((answer) => answer < 0)) throw new Error("Please answer all five questions.");
      const result = await api<{ score: number }>("/candidate-flow/submit", { answers }, token);
      setScore(result.score);
      setStep("complete");
    });
  }

  function playSound() {
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(new SpeechSynthesisUtterance(language === "hi" ? "नमस्ते। आवाज़ की जाँच पूरी हुई।" : "Hello. Your sound check is complete."));
    }
  }

  const progress = Math.min(stageNumber, 6);
  const label = step === "assessment" ? `${copy.questionLabel} ${Math.max(1, answers.findIndex((answer) => answer < 0) + 1)} OF 5` : step === "complete" ? "COMPLETE" : ({ phone: "PHONE VERIFICATION", otp: "PHONE VERIFICATION", language: "LANGUAGE", sound: "SOUND CHECK", job: "JOB INVITATION", resume: "RESUME", permissions: "PERMISSIONS" } as Record<string, string>)[step];

  return (
    <main className="page-shell">
      {step === "resume" ? <section className="resume-screen">
        <header className="resume-brand"><div className="resume-logo">◆</div><b>Record</b><span>⋮</span></header>
        <div className="resume-center"><div className="resume-symbol">◆</div><h1>Tap to resume</h1><p>Continue from where you left off</p>
          {error && <div className="error" role="alert">{error}</div>}
          <button className="resume-button" onClick={() => setStep("permissions")}>Resume verification <span>→</span></button>
          <div className="resume-details"><div><span>▣</span><small>Company</small><b>Record</b></div><div><span>▱</span><small>Role</small><b>{session?.role.title ?? "Picker & Packer"}</b></div></div>
        </div>
        <div className="resume-volume">◖)) &nbsp; Keep your volume high</div>
      </section> : <>
      <header className="phone-top"><span className="close-mark">×</span><div><b>WhatsApp</b><small>verify.userrecord.io · candidate assessment</small></div><span className="menu-mark">⋮</span></header>
      <section className="assessment-shell">
        <div className="brand-row"><div className="brand-mark">◆</div><div className="brand-title"><b>Record</b><small>Skill assessment</small></div><span className="help">ⓘ Help</span></div>
        <div className="progress-head"><span>{label}</span><span>{Math.min(progress + 1, 6)} of 6</span></div>
        <div className="progress-bars">{Array.from({ length: 6 }, (_, i) => <i key={i} className={i <= progress ? "active" : ""} />)}</div>
        <div className="content-area">
          <section className="card main-card">
            {error && <div className="error" role="alert">{error}</div>}
            {step === "phone" && <>
              <div className="eyebrow">CANDIDATE VERIFICATION</div><h1>Verify your WhatsApp number</h1><p>We’ll send a one-time code to your WhatsApp number to confirm it’s yours.</p>
              <form onSubmit={start} className="form-stack"><label>Your name<input autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Enter your name" required /></label><label>WhatsApp number<input autoComplete="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+919876543210" pattern="\+[1-9][0-9]{7,14}" title="Use international format, for example +919876543210" required /></label><button className="primary" disabled={busy}>{busy ? "Sending code…" : "Send WhatsApp code"}</button></form>
            </>}
            {step === "otp" && <><div className="eyebrow">PHONE VERIFICATION</div><h1>Enter your verification code</h1><p>We sent a code to <b>{phone}</b>. It expires in 5 minutes.</p>{demoOtp && <div className="error">Local demo OTP: <b>{demoOtp}</b> — not sent to WhatsApp.</div>}<form onSubmit={verify} className="form-stack"><label>6-digit code<input inputMode="numeric" autoComplete="one-time-code" maxLength={10} value={code} onChange={(e) => setCode(e.target.value)} placeholder="Enter code" required /></label><button className="primary" disabled={busy}>{busy ? "Verifying…" : "Verify and continue"}</button></form></>}
            {step === "language" && <><div className="eyebrow">LANGUAGE</div><h1>{copy.languagePrompt}</h1><div className="language-grid"><button className="language-card" onClick={() => void chooseLanguage("en")} disabled={busy}><span className="language-icon">A</span><span><b>English</b><small>English</small></span></button><button className="language-card" onClick={() => void chooseLanguage("hi")} disabled={busy}><span className="language-icon">अ</span><span><b>हिन्दी</b><small>Hindi</small></span></button></div><p className="hint">Tap a language to continue.</p></>}
            {step === "sound" && <><div className="eyebrow">SOUND CHECK</div><h1>{copy.sound}</h1><p>Play a short greeting, then confirm you can hear it.</p><button className="secondary wide" onClick={playSound}>◖)) Play sound</button><button className="primary" disabled={busy} onClick={() => setStep("job")}>{copy.hear}</button></>}
            {step === "job" && <><div className="eyebrow">JOB INVITATION</div><h1>{copy.jobIntro}</h1><div className="job-card"><div><span>Job title</span><b>{session?.role.title ?? "Picker & Packer"}</b></div><div><span>Location</span><b>{session?.role.location ?? "Coimbatore, Tamil Nadu"}</b></div><div><span>Salary</span><b>{session?.role.salary ?? "₹20,000 – ₹25,000 / month"}</b></div><div><span>Shift</span><b>{session?.role.shift ?? "Day shift"}</b></div></div><p>Would you like to continue with this opportunity?</p><div className="button-stack"><button className="primary" disabled={busy} onClick={() => void chooseInterest(true)}>{copy.interested}</button><button className="secondary" disabled={busy} onClick={() => void chooseInterest(false)}>{copy.notNow}</button></div></>}
            {step === "permissions" && <><div className="eyebrow">PERMISSIONS</div><h1>{copy.permissionTitle}</h1><p>{copy.permissionBody}</p><div className="permission-grid"><div><b>🎙</b><span>Microphone</span></div><div><b>▣</b><span>Camera</span></div><div><b>⌖</b><span>Location</span></div></div><p className="hint">{messageStatus}</p>{assessmentLink && <div className="share-link"><span>Assessment link</span><a href={assessmentLink} target="_blank" rel="noreferrer">{assessmentLink}</a></div>}<button className="primary" disabled={busy} onClick={() => void continueToAssessment()}>{busy ? "Preparing questions…" : copy.allow}</button></>}
            {step === "assessment" && <><div className="eyebrow">PICKER &amp; PACKER SKILL CHECK</div><h1>Answer the five questions</h1><div className="quiz-progress"><span style={{ width: `${Math.round((answers.filter((a) => a >= 0).length / questions.length) * 100)}%` }} /></div><div className="question-list">{questions.map((question, index) => <fieldset className="question" key={question.id}><legend><span>Q{index + 1}</span> {question.prompt}</legend>{question.options.map((option, optionIndex) => <label className="answer-option" key={optionIndex}><input type="radio" name={`question-${question.id}`} checked={answers[index] === optionIndex} onChange={() => setAnswers((previous) => previous.map((value, i) => i === index ? optionIndex : value))} />{option}</label>)}</fieldset>)}</div><button className="primary" disabled={busy} onClick={() => void submitAssessment()}>{busy ? "Submitting…" : copy.submit}</button></>}
            {step === "complete" && <div className="complete-state"><div className="complete-icon">✓</div><div className="eyebrow">ASSESSMENT COMPLETE</div><h1>{score === null ? "Thanks for letting us know" : copy.thanks}</h1><p>{score === null ? "Your response has been recorded." : `Your score: ${score} out of ${questions.length || 5}. The hiring team can now review your answers.`}</p></div>}
          </section>
          <footer className="privacy-note">Your information is used for this candidate assessment. Never share your verification code with anyone.</footer>
        </div>
      </section>
      </>}
    </main>
  );
}
