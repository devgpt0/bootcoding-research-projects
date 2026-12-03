"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { COMPANY, HELP_PHONE, INTERVIEW, VERIFIED } from "@/lib/config";
import { en, findLanguage, LANGUAGES, translator, type Dict, type T } from "@/lib/i18n";
import { QUESTIONS, STEPS, type Answer, type Question } from "@/lib/questions";
import { loadLang, loadSession, newSession, saveLang, saveSession, type Session } from "@/lib/session";
import Composer from "./Composer";
import Icon from "./Icon";
import Sheet from "./Sheet";
import { VoicePlayer } from "./Voice";

const TYPING_MS = 450;
const plain = (text: string) => text.replaceAll("**", "");
const ENGLISH_LANGUAGE_NAMES: Record<string, string> = {
  en: "English", hi: "Hindi", mr: "Marathi", bn: "Bengali",
  ta: "Tamil", te: "Telugu", kn: "Kannada", ur: "Urdu",
};

/** Turns **bold** into <strong>. No HTML is ever injected. */
const rich = (text: string) =>
  text.split("**").map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part));

export default function Chat({ startFresh = false }: { startFresh?: boolean }) {
  const [session, setSession] = useState<Session | null>(null); // null until read from the phone
  const [lang, setLang] = useState(LANGUAGES[0]);
  const [dict, setDict] = useState<Partial<Dict>>(en);
  const [sheet, setSheet] = useState<"lang" | "help" | null>(null);
  const [typing, setTyping] = useState(false);
  const [welcomeDone, setWelcomeDone] = useState(false);
  const [languageChosen, setLanguageChosen] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState(false);
  const [justDone, setJustDone] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const wantedLang = useRef("en");
  const spokenPrompt = useRef("");
  const spokenLanguagePrompt = useRef("");
  const spokenLanguageConfirmation = useRef("");
  const spokenCompletion = useRef(false);
  const typingTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const speak = useSpeech(lang.tag);

  const translate = translator(dict);
  const t: T = (key, vars) => translate(key, { company: COMPANY, role: INTERVIEW.role, ...vars });

  async function changeLang(code: string, remember = true) {
    const next = findLanguage(code) ?? LANGUAGES[0];
    wantedLang.current = next.code;
    if (remember) saveLang(next.code);
    try {
      const { default: words } = await next.load();
      if (wantedLang.current !== next.code) return; // a newer choice was made meanwhile
      setDict(words);
      setLang(next);
      document.documentElement.lang = next.code;
      document.documentElement.dir = next.rtl ? "rtl" : "ltr";
    } catch {
      // Offline: keep showing the current language.
    }
  }

  // First visit: ?lang=hi in the link, then the saved choice, then the phone's language.
  useEffect(() => {
    const fromLink = findLanguage(new URLSearchParams(location.search).get("lang"));
    const fromPhone = navigator.languages.map(findLanguage).find(Boolean);
    const first = fromLink ?? findLanguage(loadLang()) ?? fromPhone ?? LANGUAGES[0];
    changeLang(first.code, false).finally(() => {
      if (startFresh) {
        setSession(newSession());
      } else {
        setSession(loadSession());
      }
    });
    return () => clearTimeout(typingTimer.current);
  }, [startFresh]);

  useEffect(() => {
    if (session) saveSession(session);
  }, [session]);

  const started = !!session?.consentAt;
  const done = !!session?.doneAt;
  const answers = session?.answers ?? {};
  const current = QUESTIONS.find((q) => !answers[q.id]);
  const editing = editingId ? QUESTIONS.find((q) => q.id === editingId) : undefined;
  const activeQuestion = editing ?? current;
  const review = started && !done && !current && !editing;
  const answered = current ? QUESTIONS.slice(0, QUESTIONS.indexOf(current)) : QUESTIONS;

  useEffect(() => {
    if (started && !done) end.current?.scrollIntoView({ block: "end" });
  }, [started, done, answered.length, typing, sendError]);

  function update(change: (s: Session) => Session) {
    speak.stop();
    setSession((s) => s && change(s));
  }

  function showTyping() {
    setTyping(true);
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => setTyping(false), TYPING_MS);
  }

  function start() {
    spokenPrompt.current = "";
    update((s) => ({ ...s, consentAt: Date.now() }));
    showTyping();
  }

  async function chooseLanguage(code: string) {
    speak.stop();
    await changeLang(code);
    spokenLanguageConfirmation.current = "";
    setLanguageChosen(true);
  }

  function answer(q: Question, value: Omit<Answer, "at">) {
    update((s) => ({ ...s, answers: { ...s.answers, [q.id]: { ...value, at: Date.now() } } }));
    if (editingId === q.id) setEditingId(null);
    showTyping();
  }

  function editAnswer(q: Question) {
    speak.stop();
    spokenPrompt.current = "";
    setSendError(false);
    setEditingId(q.id);
    showTyping();
  }

  function undo() {
    const last = answered.at(-1);
    if (!last) return;
    spokenPrompt.current = "";
    setSendError(false);
    update((s) => {
      const { [last.id]: _removed, ...rest } = s.answers;
      return { ...s, answers: rest };
    });
  }

  function restart() {
    spokenPrompt.current = "";
    spokenCompletion.current = false;
    setEditingId(null);
    setJustDone(false);
    setSendError(false);
    setWelcomeDone(false);
    setLanguageChosen(false);
    update(newSession);
  }

  async function submit() {
    if (!session || sending) return;
    setSending(true);
    setSendError(false);
    try {
      const { id, consentAt } = session;
      const form = new FormData();
      form.set("application", JSON.stringify({ id, consentAt, lang: lang.code, answers }));
      for (const [questionId, answer] of Object.entries(answers)) {
        if (answer.audio) form.set(`audio:${questionId}`, answer.audio, questionId);
      }
      const res = await fetch("/api/applications", { method: "POST", body: form });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setJustDone(true);
      // Personal answers are removed from the phone once the server has them.
      update((s) => ({ ...s, answers: {}, doneAt: Date.now() }));
    } catch {
      setSendError(true);
    } finally {
      setSending(false);
    }
  }

  const step = done ? STEPS.length : !welcomeDone ? 1 : !languageChosen ? 2 : !started ? 3 : activeQuestion?.step ?? STEPS.length;
  const title = done ? t("allDone") : !welcomeDone ? t("tapToStart") : !languageChosen ? t("chooseLanguage") : !started ? t("volumeCheck") : review ? t("reviewTitle") : activeQuestion ? t(STEPS[step - 1]) : t("reviewTitle");
  const isFilled = (n: number) => done || (!welcomeDone && n === 1) || (welcomeDone && !languageChosen && n < 2) || (languageChosen && !started && n < 3) || (started && (!activeQuestion || n < step));
  const isCurrent = (n: number) => (!welcomeDone && n === 1) || (welcomeDone && !languageChosen && n === 2) || (languageChosen && !started && n === 3) || (started && n === step);

  const questionText = (q: Question) => t(q.prompt, {
    location: INTERVIEW.location,
    question1: INTERVIEW.roleQuestions[0],
    question2: INTERVIEW.roleQuestions[1],
  });

  useEffect(() => {
    if (!welcomeDone || languageChosen || !session || !speak.available) return;
    const key = lang.code;
    if (spokenLanguagePrompt.current === key) return;
    spokenLanguagePrompt.current = key;
    speak.say(plain(t("languageQuestion")));
  }, [welcomeDone, languageChosen, session, lang.code, speak.available]);

  useEffect(() => {
    if (!languageChosen || started || !speak.available) return;
    const key = lang.code;
    if (spokenLanguageConfirmation.current === key) return;
    spokenLanguageConfirmation.current = key;
    speak.say(plain(t("languageConfirmed", { language: lang.name })));
  }, [languageChosen, started, lang.code, lang.name, speak.available]);

  useEffect(() => {
    if (!started || done || typing || !activeQuestion || !speak.available) return;
    const key = `${lang.code}:${activeQuestion.id}`;
    if (spokenPrompt.current === key) return;
    spokenPrompt.current = key;
    speak.say(plain(questionText(activeQuestion)));
  }, [started, done, typing, activeQuestion?.id, lang.code, speak.available]);

  useEffect(() => {
    if (!done || !justDone || !speak.available || spokenCompletion.current) return;
    spokenCompletion.current = true;
    speak.say(plain(t("completionThanks")));
  }, [done, justDone, lang.code, speak.available]);

  const bubble = (key: string, text: string, extra?: ReactNode) => (
    <Incoming key={key} text={text}>
      {extra}
    </Incoming>
  );

  const ask = (q: Question) =>
    bubble(q.id, questionText(q));

  const languageGrid = (
    <div className="langs">
      {LANGUAGES.map((l) => (
        <button key={l.code} lang={l.code} className="lang" aria-pressed={l.code === lang.code}
          onClick={() => { speak.stop(); changeLang(l.code); setSheet(null); }}>
          {l.name}
          {l.code === lang.code && <Icon name="check" size={18} />}
        </button>
      ))}
    </div>
  );

  return (
    <div className="interview-ui">
    <main className="frame">
      <header className="top">
        <div className="top-row">
          <img className="logo" src="/logo.svg" alt="" width={30} height={36} />
          <div className="brand">
            <h1>{COMPANY}{VERIFIED && <Verified />}</h1>
          <p>{t("interviewSubtitle")}</p>
          </div>
          <button className="pill" aria-label={t("language")} onClick={() => setSheet("lang")}>
            <Icon name="translate" size={13} />{lang.code.toUpperCase()}<Icon name="down" size={13} />
          </button>
          <button className="pill dim" onClick={() => setSheet("help")}>
            <Icon name="help" size={13} />{t("help")}
          </button>
        </div>
        <div className="progress-text">
          <span>{title}</span>
          <span>{t("stepOf", { n: step, total: STEPS.length })}</span>
        </div>
        <div className="bars" aria-hidden="true">
          {STEPS.map((s, i) => (
            <i key={s} className={isFilled(i + 1) ? "full" : isCurrent(i + 1) ? "now" : ""} />
          ))}
        </div>
      </header>

      <div className="chat" role="log" aria-live="polite" aria-busy={!session}>
        {!session ? (
          <Dots />
        ) : done ? (
          <>
            <section className="done">
              <div className="done-tick"><Icon name="check" size={24} /></div>
              <h2>{t(justDone ? "thanks" : "already")}</h2>
              <p>
                {INTERVIEW.role} · {t("doneOn", {
                  date: new Intl.DateTimeFormat(`${lang.tag}-u-nu-latn`, {
                    day: "numeric", month: "short", year: "numeric",
                  }).format(session.doneAt!),
                })}
              </p>
            </section>
            {bubble("status", t(justDone ? "msgThanks" : "msgAlready"))}
            {bubble("shared", t("msgShared"))}
            <button className="link" onClick={restart}>{t("newPerson")}</button>
          </>
        ) : !welcomeDone ? (
          <StartScreen t={t} onStart={() => setWelcomeDone(true)} />
        ) : !languageChosen ? (
          <LanguageScreen t={t} onSelect={chooseLanguage} />
        ) : !started ? (
          <VoiceCheckScreen
            language={lang.name}
            englishLanguage={ENGLISH_LANGUAGE_NAMES[lang.code]}
            t={t}
            onPlaySound={() => speak.say(plain(t("volumeSample")))}
            onConfirm={start}
          />
        ) : (
          <>
            {answered.map((q) => (
              <div className="turn" key={q.id}>
                {ask(q)}
                <Reply q={q} a={answers[q.id]} t={t} locale={lang.tag} />
              </div>
            ))}
            {!sending && answered.length > 0 && !typing && !review && !editing && (
              <button className="undo" onClick={undo}><Icon name="undo" size={15} />{t("change")}</button>
            )}
            {typing ? <Dots /> : activeQuestion ? ask(activeQuestion) : review ? (
              bubble("review", t("reviewPrompt"), (
                <ReviewAnswers answers={answers} t={t} onEdit={editAnswer} />
              ))
            ) : bubble("review", t("reviewPrompt"))}
          </>
        )}
        <div ref={end} className="end" />
      </div>

      {session && !done && started && !typing && (
        <footer className="tray">
          {activeQuestion ? (
            <Composer key={activeQuestion.id} q={activeQuestion} t={t} onAnswer={(a) => answer(activeQuestion, a)} />
          ) : (
            <>
              {sendError && <p className="error" role="alert">{t("errSend")}</p>}
              <button className="primary" disabled={sending} onClick={submit}>
                {t(sending ? "sending" : "looksRight")}
              </button>
            </>
          )}
        </footer>
      )}

      {sheet && (
        <Sheet title={t(sheet === "lang" ? "language" : "help")} closeLabel={t("close")}
          onClose={() => setSheet(null)}>
          {sheet === "lang" ? languageGrid : (
            <>
              <p className="help-text">{t("voiceHelp")}</p>
              {HELP_PHONE && <a className="primary" href={`tel:${HELP_PHONE}`}>{t("call")}</a>}
            </>
          )}
        </Sheet>
      )}
    </main>
    </div>
  );
}

function Incoming({ text, children }: {
  text: string;
  children?: ReactNode;
}) {
  return (
    <div className="in">
      <div className="who">
        <img src="/maaya.png" alt="" width={28} height={28} />
        <b>Maaya</b>
      </div>
      <p>{rich(text)}</p>
      {children}
    </div>
  );
}

function StartScreen({ t, onStart }: { t: T; onStart: () => void }) {
  return (
    <section className="welcome">
      <div className="welcome-content">
        <div className="welcome-mark"><img src="/logo.svg" alt="" width={42} height={42} /></div>
        <h2>{t("tapToStart")}</h2>
        <p className="welcome-intro">{t("startIntro")}</p>
        <button className="welcome-start" type="button" onClick={onStart}>
          {t("startInterview")}<span aria-hidden="true">→</span>
        </button>
        <div className="welcome-meta">
          <div className="welcome-meta-item"><span>{t("companyLabel")}</span><strong>{COMPANY}</strong></div>
          <div className="welcome-meta-item"><span>{t("roleLabel")}</span><strong>{INTERVIEW.role}</strong></div>
        </div>
      </div>
      <div className="volume-pill"><Icon name="speaker" size={16} />{t("volumeHint")}</div>
    </section>
  );
}

function LanguageScreen({ t, onSelect }: { t: T; onSelect: (code: string) => void }) {
  return (
    <section className="language-screen">
      <Incoming text={t("languageQuestion")} />
      <div className="language-options">
        {LANGUAGES.map((item) => (
          <button key={item.code} className="language-option" lang={item.code} type="button"
            onClick={() => onSelect(item.code)}>
            <span className="language-symbol" aria-hidden="true">{item.name.slice(0, 1)}</span>
            <span className="language-name"><b>{item.name}</b><small>{ENGLISH_LANGUAGE_NAMES[item.code]}</small></span>
          </button>
        ))}
      </div>
      <p className="language-hint">{t("languageHint")}</p>
    </section>
  );
}

function VoiceCheckScreen({ language, englishLanguage, t, onPlaySound, onConfirm }: {
  language: string;
  englishLanguage: string;
  t: T;
  onPlaySound: () => void;
  onConfirm: () => void;
}) {
  const [played, setPlayed] = useState(false);
  const [retry, setRetry] = useState(false);

  return (
    <section className="voice-check">
      <div className="out voice-check-language">
        <div>{language}<small>{englishLanguage}</small></div>
      </div>
      <Incoming text={t("voiceCheckIntro", { language: englishLanguage })} />
      <div className="sound-check-card">
        <button className="sound-play" type="button" onClick={() => {
          onPlaySound();
          setPlayed(true);
          setRetry(false);
        }}>
          <span className="sound-wave" aria-hidden="true">{Array.from({ length: 29 }, (_, i) => <i key={i} />)}</span>
          <span>{t("playSound")}</span>
        </button>
        <p>{retry ? t("volumeRetry") : t("couldHear")}</p>
      </div>
      <div className="voice-check-actions">
        <button type="button" disabled={!played} onClick={() => {
          setPlayed(false);
          setRetry(true);
        }}>× {t("no")}</button>
        <button type="button" disabled={!played} onClick={onConfirm}>✓ {t("yes")}</button>
      </div>
    </section>
  );
}

function ReviewAnswers({ answers, t, onEdit }: {
  answers: Record<string, Answer>;
  t: T;
  onEdit: (q: Question) => void;
}) {
  return (
    <div className="review-card">
      {QUESTIONS.map((q) => {
        const answer = answers[q.id];
        const label = t(STEPS[q.step - 1]);
        const option = q.type === "choice" ? q.options.find((item) => item.id === answer?.text) : undefined;
        return (
          <div className="review-row" key={q.id}>
            <div className="review-head">
              <span>{label}</span>
              <button type="button" className="review-edit" aria-label={`${t("edit")} ${label}`}
                onClick={() => onEdit(q)}>{t("edit")}</button>
            </div>
            {answer?.audio ? (
              <>
                <p className="review-audio-label">{t("voice")}</p>
                <VoicePlayer blob={answer.audio} label={t("voice")} />
              </>
            ) : (
              <div className="review-value">{option ? t(option.label) : answer?.text}</div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Reply({ q, a, t, locale }: { q: Question; a: Answer; t: T; locale: string }) {
  let body: ReactNode = a.text;
  if (a.audio) {
    body = <VoicePlayer blob={a.audio} label={t("voice")} />;
  } else if (q.type === "choice") {
    const option = q.options.find((o) => o.id === a.text);
    body = option && `${option.icon} ${t(option.label)}`;
  }
  return (
    <div className="out">
      <div dir="auto">{body}</div>
      <small>
        {new Intl.DateTimeFormat(`${locale}-u-nu-latn`, { hour: "numeric", minute: "2-digit" }).format(a.at)}
        <Icon name="check" size={14} />
      </small>
    </div>
  );
}

const Dots = () => <div className="in dots" aria-hidden="true"><i /><i /><i /></div>;

const Verified = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#3b82f6" d="m12 0 3 2.600 3.900-.5 1.200 3.800 3.500 1.900-1.100 3.800 1.500 3.700-3.200 2.300-.5 4-4 .2L13.500 24 12 23.200 10.500 24l-2.800-2.200-4-.2-.5-4L0 15.300l1.500-3.700L.4 7.800l3.500-1.900L5.100 2.100 9 2.600z" />
    <path fill="none" stroke="#000" strokeWidth="2.500" strokeLinecap="round" strokeLinejoin="round" d="m7.500 12.300 3 3 6-6.300" />
  </svg>
);

/** Read-aloud using the phone's own voices. Hidden if it has none for this language. */
function useSpeech(tag: string) {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);

  useEffect(() => {
    const synth = window.speechSynthesis;
    if (!synth) return;
    const refresh = () => setVoices(synth.getVoices());
    refresh();
    synth.addEventListener?.("voiceschanged", refresh);
    return () => {
      synth.removeEventListener?.("voiceschanged", refresh);
      synth.cancel();
    };
  }, []);

  const base = tag.split("-")[0];
  const code = (v: SpeechSynthesisVoice) => v.lang.replace("_", "-"); // Android uses hi_IN
  const voice = voices.find((v) => code(v) === tag)
    ?? voices.find((v) => code(v).split("-")[0] === base)
    ?? voices.find((v) => v.default)
    ?? voices[0];

  return {
    available: !!voice,
    stop: () => window.speechSynthesis?.cancel(),
    say: (text: string) => {
      if (!voice) return;
      const speech = new SpeechSynthesisUtterance(text);
      speech.voice = voice;
      speech.lang = voice.lang;
      speech.rate = 0.9;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(speech);
    },
  };
}
