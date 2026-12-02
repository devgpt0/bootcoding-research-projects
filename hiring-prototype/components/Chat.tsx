"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { COMPANY, HELP_PHONE, VERIFIED } from "@/lib/config";
import { en, findLanguage, LANGUAGES, translator, type Dict, type T } from "@/lib/i18n";
import { QUESTIONS, STEPS, type Answer, type Question } from "@/lib/questions";
import { loadLang, loadSession, newSession, saveLang, saveSession, type Session } from "@/lib/session";
import Composer from "./Composer";
import Icon from "./Icon";
import Sheet from "./Sheet";
import { VoicePlayer } from "./Voice";

const TYPING_MS = 450;
const plain = (text: string) => text.replaceAll("**", "");

/** Turns **bold** into <strong>. No HTML is ever injected. */
const rich = (text: string) =>
  text.split("**").map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part));

export default function Chat() {
  const [session, setSession] = useState<Session | null>(null); // null until read from the phone
  const [lang, setLang] = useState(LANGUAGES[0]);
  const [dict, setDict] = useState<Partial<Dict>>(en);
  const [sheet, setSheet] = useState<"lang" | "help" | null>(null);
  const [typing, setTyping] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState(false);
  const [justDone, setJustDone] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const wantedLang = useRef("en");
  const typingTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const spokenMessages = useRef(new Set<string>());
  const speak = useSpeech(lang.tag);

  const speakNewMessage = useCallback((id: string, text: string) => {
    if (!speak.available || spokenMessages.current.has(id)) return;
    spokenMessages.current.add(id);
    speak.say(plain(text));
  }, [speak.available, speak.say]);

  const translate = translator(dict);
  const t: T = (key, vars) => translate(key, { company: COMPANY, role: translate("role"), ...vars });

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
    changeLang(first.code, false).finally(() => setSession(loadSession()));
    return () => clearTimeout(typingTimer.current);
  }, []);

  useEffect(() => {
    if (session) saveSession(session);
  }, [session]);

  const started = !!session?.consentAt;
  const done = !!session?.doneAt;
  const answers = session?.answers ?? {};
  const current = QUESTIONS.find((q) => !answers[q.id]);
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
    update((s) => ({ ...s, consentAt: Date.now() }));
    showTyping();
  }

  function answer(q: Question, value: Omit<Answer, "at">) {
    update((s) => ({ ...s, answers: { ...s.answers, [q.id]: { ...value, at: Date.now() } } }));
    showTyping();
  }

  function undo() {
    const last = answered.at(-1);
    if (!last) return;
    setSendError(false);
    update((s) => {
      const { [last.id]: _removed, ...rest } = s.answers;
      return { ...s, answers: rest };
    });
  }

  function restart() {
    setJustDone(false);
    setSendError(false);
    update(newSession);
  }

  async function submit() {
    if (!session || sending) return;
    setSending(true);
    setSendError(false);
    try {
      const { id, consentAt } = session;
      const form = new FormData();
      const audio = Object.values(answers).find((a) => a.audio)?.audio;
      form.set("application", JSON.stringify({ id, consentAt, lang: lang.code, answers }));
      if (audio) form.set("audio", audio, "voice");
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

  const step = done ? STEPS.length : !started ? 0 : current?.step ?? STEPS.length;
  const title = done ? t("allDone") : !started ? t("ready") : current ? t(STEPS[step - 1]) : t("review");
  const isFilled = (n: number) => done || (started && (!current || n < step));

  const bubble = (key: string, text: string, extra?: ReactNode) => (
    <Incoming key={key} id={key} text={text} listen={t("listen")} onAutoSpeak={speakNewMessage}
      onListen={speak.available ? () => speak.say(plain(text)) : undefined}>
      {extra}
    </Incoming>
  );

  const ask = (q: Question) =>
    bubble(
      q.id,
      t(q.prompt, q.type === "shelf" ? { target: q.target } : {}),
      q.type === "pick" && (
        <ul className="order">
          {q.items.map((i) => (
            <li key={i.id}><span aria-hidden="true">{i.icon}</span><span className="order-name">{t(i.label)}</span><b dir="ltr">× {i.qty}</b></li>
          ))}
        </ul>
      ),
    );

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
    <main className="frame">
      <header className="top">
        <div className="top-row">
          <img className="logo" src="/logo.svg" alt="" width={30} height={36} />
          <div className="brand">
            <h1>{COMPANY}{VERIFIED && <Verified />}</h1>
            <p>{t("subtitle")}</p>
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
            <i key={s} className={isFilled(i + 1) ? "full" : started && i + 1 === step ? "now" : ""} />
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
                {t("role")} · {t("doneOn", {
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
        ) : (
          <>
            {bubble("hello", t("hello"))}
            {bubble("intro", t("intro"))}
            {!started && (
              <section className="card">
                <h2>{t("language")}</h2>
                {languageGrid}
              </section>
            )}
            {started && answered.map((q) => (
              <div className="turn" key={q.id}>
                {ask(q)}
                <Reply q={q} a={answers[q.id]} t={t} locale={lang.tag} />
              </div>
            ))}
            {started && !sending && answered.length > 0 && !typing && (
              <button className="undo" onClick={undo}><Icon name="undo" size={15} />{t("change")}</button>
            )}
            {started && (typing ? <Dots /> : current ? ask(current) : bubble("review", t("reviewMsg")))}
          </>
        )}
        <div ref={end} className="end" />
      </div>

      {session && !done && !(started && typing) && (
        <footer className="tray">
          {!started ? (
            <>
              <p className="consent">{t("consent")}</p>
              <button className="primary" onClick={start}>{t("start")}</button>
            </>
          ) : current ? (
            <Composer
              key={current.id}
              q={current}
              t={t}
              language={lang.code}
              role={t("role")}
              onAnswer={(a) => answer(current, a)}
            />
          ) : (
            <>
              {sendError && <p className="error" role="alert">{t("errSend")}</p>}
              <button className="primary" disabled={sending} onClick={submit}>
                {t(sending ? "sending" : "submit")}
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
              <p className="help-text">{t("helpText")}</p>
              {HELP_PHONE && <a className="primary" href={`tel:${HELP_PHONE}`}>{t("call")}</a>}
            </>
          )}
        </Sheet>
      )}
    </main>
  );
}

function Incoming({ id, text, listen, onListen, onAutoSpeak, children }: {
  id: string;
  text: string;
  listen: string;
  onListen?: () => void;
  onAutoSpeak: (id: string, text: string) => void;
  children?: ReactNode;
}) {
  useEffect(() => {
    onAutoSpeak(id, text);
  }, [id, text, onAutoSpeak]);

  return (
    <div className="in">
      <div className="who">
        <img src="/maaya.png" alt="" width={28} height={28} />
        <b>Maaya</b>
        {onListen && (
          <button className="icon-btn" aria-label={listen} onClick={onListen}>
            <Icon name="speaker" size={18} />
          </button>
        )}
      </div>
      <p>{rich(text)}</p>
      {children}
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
  } else if (q.type === "pick") {
    body = q.items.map((i) => `${i.icon} × ${a.counts?.[i.id] ?? 0}`).join("   ");
  }
  return (
    <div className="out">
      <div dir={q.type === "phone" || q.type === "shelf" || q.type === "pick" ? "ltr" : "auto"}>{body}</div>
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
  const voice = voices.find((v) => code(v) === tag) ?? voices.find((v) => code(v).split("-")[0] === base);
  const stop = useCallback(() => window.speechSynthesis?.cancel(), []);
  const say = useCallback((text: string) => {
    if (!voice) return;
    const speech = new SpeechSynthesisUtterance(text);
    speech.voice = voice;
    speech.lang = voice.lang;
    speech.rate = 0.9;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(speech);
  }, [voice]);

  return {
    available: !!voice,
    stop,
    say,
  };
}
