
"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { COMPANY, HELP_PHONE, INTERVIEW, VERIFIED } from "@/lib/config";
import { en, findLanguage, LANGUAGES, translator, type Dict, type T } from "@/lib/i18n";
import hi from "@/locales/hi.json";
import { QUESTIONS, STEPS, type Answer, type Question } from "@/lib/questions";
import { loadSession, newSession, saveLang, saveSession, type Session } from "@/lib/session";
import Composer from "./Composer";
import CameraVerification from "./CameraVerification";
import Icon from "./Icon";
import Sheet from "./Sheet";
import { VoicePlayer } from "./Voice";

const TYPING_MS = 450;
const plain = (text: string) => text.replaceAll("**", "");

const ENGLISH_LANGUAGE_NAMES: Record<string, string> = {
  en: "English",
  hi: "Hindi",
  mr: "Marathi",
  bn: "Bengali",
  ta: "Tamil",
  te: "Telugu",
  kn: "Kannada",
  ur: "Urdu",
};

/** Turns **bold** into <strong>. No HTML is ever injected. */
const rich = (text: string) =>
  text.split("**").map((part, i) =>
    i % 2 ? <strong key={i}>{part}</strong> : part
  );

type LinkStatus = "loading" | "ready" | "expired" | "error";

export default function Chat({
  startFresh = false,
  linkStatus = "ready",
  linkError = "",
  autoStart = false,
}: {
  startFresh?: boolean;
  linkStatus?: LinkStatus;
  linkError?: string;
  autoStart?: boolean;
}) {
  const [session, setSession] = useState<Session | null>(null);
  const [lang, setLang] = useState(findLanguage("hi") ?? LANGUAGES[0]);
  const [dict, setDict] = useState<Partial<Dict>>(hi);
  const [sheet, setSheet] = useState<"lang" | "help" | null>(null);
  const [typing, setTyping] = useState(false);
  const [welcomeDone, setWelcomeDone] = useState(false);
  const [languageChosen, setLanguageChosen] = useState(false);
  const [cameraVerified, setCameraVerified] = useState(false);
  const [cameraCheckPassed, setCameraCheckPassed] = useState(false);
  const [jobDetailsConfirmed, setJobDetailsConfirmed] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState(false);
  const [justDone, setJustDone] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [questionAudioEndedKey, setQuestionAudioEndedKey] = useState("");

  const end = useRef<HTMLDivElement>(null);
  const wantedLang = useRef("hi");
  const spokenPrompt = useRef("");
  const spokenLanguagePrompt = useRef("");
  const spokenLanguageConfirmation = useRef("");
  const spokenCompletion = useRef(false);
  const spokenJobDetails = useRef("");
  const spokenReview = useRef("");
  const typingTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const speak = useSarvamSpeech(lang.code);

  const translate = translator(dict);
  const t: T = (key, vars) =>
    translate(key, { company: COMPANY, role: INTERVIEW.role, ...vars });

  async function changeLang(code: string, remember = true) {
    const next = findLanguage(code) ?? LANGUAGES[0];

    wantedLang.current = next.code;

    if (remember) saveLang(next.code);

    try {
      const { default: words } = await next.load();

      if (wantedLang.current !== next.code) return;

      setDict(words);
      setLang(next);

      document.documentElement.lang = next.code;
      document.documentElement.dir = next.rtl ? "rtl" : "ltr";
    } catch {
      // Offline: keep showing the current language.
    }
  }

  useEffect(() => {
    if (linkStatus !== "ready") {
      setSession(null);
      return () => clearTimeout(typingTimer.current);
    }

    const defaultLanguage = findLanguage("hi") ?? LANGUAGES[0];

    changeLang(defaultLanguage.code, true).finally(() => {
      if (startFresh) {
        setSession(newSession());
      } else {
        setSession(loadSession());
      }
    });

    return () => clearTimeout(typingTimer.current);
  }, [startFresh, linkStatus]);

  useEffect(() => {
    if (session) saveSession(session);
  }, [session]);

  // Automatically skip the welcome screen when the invitation requests it.
  useEffect(() => {
    if (autoStart && linkStatus === "ready") {
      setWelcomeDone(true);
    }
  }, [autoStart, linkStatus]);

  const started = !!session?.consentAt;
  const done = !!session?.doneAt;
  const answers = session?.answers ?? {};

  // Always select the next unanswered predefined question.
  const current = QUESTIONS.find((q) => !answers[q.id]);

  const editing = editingId
    ? QUESTIONS.find((q) => q.id === editingId)
    : undefined;

  const activeQuestion = editing ?? current;
  const review = started && !done && !current && !editing;

  const answered = current
    ? QUESTIONS.slice(0, QUESTIONS.indexOf(current))
    : QUESTIONS;

  useEffect(() => {
    if (started && !done) {
      end.current?.scrollIntoView({ block: "end" });
    }
  }, [started, done, answered.length, typing, sendError]);

  function update(change: (s: Session) => Session) {
    speak.stop();
    setSession((s) => s && change(s));
  }

  function showTyping() {
    setTyping(true);

    clearTimeout(typingTimer.current);

    typingTimer.current = setTimeout(() => {
      setTyping(false);
    }, TYPING_MS);
  }

  function start() {
    spokenPrompt.current = "";

    update((s) => ({
      ...s,
      consentAt: Date.now(),
    }));

    showTyping();
  }

  async function chooseLanguage(code: string) {
    speak.stop();

    spokenLanguageConfirmation.current = "";

    await changeLang(code);

    setLanguageChosen(true);
  }

  function answer(q: Question, value: Omit<Answer, "at">) {
    update((s) => ({
      ...s,
      answers: {
        ...s.answers,
        [q.id]: {
          ...value,
          at: Date.now(),
        },
      },
    }));

    if (editingId === q.id) {
      setEditingId(null);
    }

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

      return {
        ...s,
        answers: rest,
      };
    });
  }

  function restart() {
    const hindi = findLanguage("hi") ?? LANGUAGES[0];

    speak.stop();
    wantedLang.current = hindi.code;
    saveLang(hindi.code);
    setLang(hindi);
    setDict(hi);
    document.documentElement.lang = hindi.tag;
    document.documentElement.dir = hindi.rtl ? "rtl" : "ltr";

    spokenPrompt.current = "";
    spokenCompletion.current = false;
    spokenLanguagePrompt.current = "";
    spokenLanguageConfirmation.current = "";
    spokenReview.current = "";
    setEditingId(null);
    setJustDone(false);
    setSendError(false);
    setWelcomeDone(false);
    setLanguageChosen(false);
    setCameraVerified(false);
    setJobDetailsConfirmed(false);
    spokenJobDetails.current = "";

    update(newSession);
  }

  async function submit() {
    if (!session || sending) return;

    setSending(true);
    setSendError(false);

    try {
      const { id, consentAt } = session;

      const form = new FormData();

      form.set(
        "application",
        JSON.stringify({
          id,
          consentAt,
          lang: lang.code,
          answers,
        })
      );

      for (const [questionId, answer] of Object.entries(answers)) {
        if (answer.audio) {
          form.set(`audio:${questionId}`, answer.audio, questionId);
        }
      }

      const apiBase = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, "") || "";
      const res = await fetch(`${apiBase}/api/applications`, {
        method: "POST",
        body: form,
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      setJustDone(true);

      update((s) => ({
        ...s,
        answers: {},
        doneAt: Date.now(),
      }));
    } catch {
      setSendError(true);
    } finally {
      setSending(false);
    }
  }

  const welcomeCompleted = welcomeDone || (autoStart && linkStatus === "ready");

  const step = done
    ? STEPS.length
    : !welcomeCompleted
      ? 1
      : !languageChosen
        ? 2
        : !started
          ? 3
          : !cameraVerified
            ? 3
            : !jobDetailsConfirmed
              ? 4
              : activeQuestion?.step ?? STEPS.length;

  const title =
    linkStatus === "loading"
      ? "Loading your interview"
      : linkStatus === "expired"
        ? "This link has expired"
        : linkStatus === "error"
          ? "Interview link unavailable"
          : done
            ? t("allDone")
            : !welcomeCompleted
              ? t("tapToStart")
              : !languageChosen
                ? t("chooseLanguage")
                : !started
                  ? t("volumeCheck")
                  : !cameraVerified
                    ? t("cameraTitle")
                    : !jobDetailsConfirmed
                      ? t("jobDetailsTitle")
                      : review
                        ? t("reviewTitle")
                        : activeQuestion
                          ? t(STEPS[step - 1])
                          : t("reviewTitle");

  const isFilled = (n: number) =>
    done ||
    (!welcomeCompleted && n === 1) ||
    (welcomeCompleted && !languageChosen && n < 2) ||
    (languageChosen && !started && n < 3) ||
    (!started && cameraCheckPassed && n === 3) ||
    (started && !cameraVerified && n < 3) ||
    (started && cameraVerified && !jobDetailsConfirmed && n < 4) ||
    (started && cameraVerified && jobDetailsConfirmed && (!activeQuestion || n < step));

  const isCurrent = (n: number) =>
    (!welcomeCompleted && n === 1) ||
    (welcomeCompleted && !languageChosen && n === 2) ||
    (languageChosen && !started && n === 3) ||
    (started && !cameraVerified && n === 3) ||
    (started && cameraVerified && !jobDetailsConfirmed && n === 4) ||
    (started && cameraVerified && jobDetailsConfirmed && n === step);

  // Read role-specific questions from the currently selected locale.
  const jobDetailsSpeech =
    lang.code === "en"
      ? t("jobDetailsIntro")
      : t("interviewIntro", { role: INTERVIEW.role });

  const questionText = (q: Question) => {
    const promptById: Record<string, keyof Dict> = {
      fullName: "qName",
      experience: "qWorkExperience",
      location: "qLocation",
      roleQuestion1: "qRole1",
      roleQuestion2: "qRole2",
    };

    const prompt = q.prompt ?? promptById[q.id];

    if (prompt) {
      return t(prompt, {
        location: INTERVIEW.location,
        question1: t("roleQuestion1"),
        question2: t("roleQuestion2"),
      });
    }

    return q.text?.replaceAll("{location}", INTERVIEW.location) ?? "";
  };

  function continueToFirstQuestion() {
    setJobDetailsConfirmed(true);

    const firstQuestion = QUESTIONS[0];
    const key = `${lang.code}:${firstQuestion.id}`;

    setQuestionAudioEndedKey("");

    if (speak.say(plain(questionText(firstQuestion)))) {
      spokenPrompt.current = key;
    }
  }

  function replayQuestion(q: Question) {
    const key = `${lang.code}:${q.id}`;

    setQuestionAudioEndedKey("");

    if (speak.say(plain(questionText(q)))) {
      spokenPrompt.current = key;
    }
  }

  // Read the language-selection question using TTS.
  useEffect(() => {
    if (!welcomeDone || languageChosen || !session || !speak.available) {
      return;
    }

    const key = lang.code;

    if (spokenLanguagePrompt.current === key) return;

    if (speak.say(plain(t("languageQuestion")))) {
      spokenLanguagePrompt.current = key;
    }
  }, [
    welcomeDone,
    languageChosen,
    session,
    lang.code,
    speak.available,
  ]);

  useEffect(() => {
    if (!activeQuestion) {
      setQuestionAudioEndedKey("");
      return;
    }

    const key = `${lang.code}:${activeQuestion.id}`;

    if (spokenPrompt.current !== key) return;

    if (speak.speaking) {
      setQuestionAudioEndedKey("");
    } else {
      setQuestionAudioEndedKey(key);
    }
  }, [activeQuestion?.id, lang.code, speak.speaking]);

  // Speak the language confirmation and Voice Check introduction.
  useEffect(() => {
    if (
      !session ||
      done ||
      !welcomeDone ||
      !languageChosen ||
      started ||
      !speak.available ||
      spokenLanguageConfirmation.current === lang.code
    ) {
      return;
    }

    const message = [
      plain(t("voiceCheckIntro", {
        language: ENGLISH_LANGUAGE_NAMES[lang.code],
      })),
      plain(t("playSoundInstruction")),
    ]
      .filter(Boolean)
      .join(". ");

    if (speak.say(message)) {
      spokenLanguageConfirmation.current = lang.code;
    }
  }, [
    session,
    done,
    welcomeDone,
    languageChosen,
    started,
    lang.code,
    speak.available,
    dict,
  ]);

  // Read job details and the continue instruction only once per language.
  useEffect(() => {
    if (
      !started ||
      !cameraVerified ||
      jobDetailsConfirmed ||
      !speak.available ||
      spokenJobDetails.current === lang.code
    ) {
      return;
    }

    const message = [
      plain(jobDetailsSpeech),
      plain(t("looksRightContinueInstruction")),
    ]
      .filter(Boolean)
      .join(". ");

    if (speak.say(message)) {
      spokenJobDetails.current = lang.code;
    }
  }, [
    started,
    cameraVerified,
    jobDetailsConfirmed,
    jobDetailsSpeech,
    lang.code,
    speak.available,
    dict,
  ]);

  // Read each predefined interview question using TTS.
  useEffect(() => {
    if (
      !started ||
      !jobDetailsConfirmed ||
      done ||
      typing ||
      !activeQuestion ||
      !speak.available
    ) {
      return;
    }

    const key = `${lang.code}:${activeQuestion.id}`;

    if (spokenPrompt.current === key) return;

    if (speak.say(plain(questionText(activeQuestion)))) {
      spokenPrompt.current = key;
    }
  }, [
    started,
    jobDetailsConfirmed,
    done,
    typing,
    activeQuestion?.id,
    lang.code,
    speak.available,
  ]);

  // Read the answer-review instruction when the review screen appears.
  useEffect(() => {
    if (!review || !speak.available || spokenReview.current === lang.code) {
      return;
    }

    if (speak.say(plain(t("reviewPrompt")))) {
      spokenReview.current = lang.code;
    }
  }, [review, lang.code, speak.available, dict]);

  // Read all completion messages after the completion screen renders.
  useEffect(() => {
    if (
      !done ||
      !justDone ||
      !speak.available ||
      spokenCompletion.current
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      const completionMessage = [
        t("msgThanks"),
        t("msgShared"),
      ]
        .map((message) => plain(message))
        .filter(Boolean)
        .join(". ");

      if (speak.say(completionMessage)) {
        spokenCompletion.current = true;
      }
    }, 700);

    return () => window.clearTimeout(timer);
  }, [
    done,
    justDone,
    lang.code,
    speak.available,
  ]);

  const bubble = (
    key: string,
    text: string,
    extra?: ReactNode,
    replay?: () => void
  ) => (
    <Incoming key={key} text={text}>
      {extra}
      {replay && (
        <button
          type="button"
          className="question-replay"
          aria-label={t("replayQuestion")}
          onClick={replay}
        >
          <Icon name="speaker" size={24} />
        </button>
      )}
    </Incoming>
  );

  const ask = (q: Question) =>
    bubble(q.id, questionText(q), undefined, () => replayQuestion(q));

  const languageGrid = (
    <div className="langs">
      {LANGUAGES.map((l) => (
        <button
          key={l.code}
          lang={l.code}
          className="lang"
          aria-pressed={l.code === lang.code}
          onClick={async () => {
            speak.stop();
            await changeLang(l.code);
            setSheet(null);
          }}
        >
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
            <img
              className="logo"
              src="/logo.svg"
              alt=""
              width={30}
              height={36}
            />

            <div className="brand">
              <h1>
                {COMPANY}
                {VERIFIED && <Verified />}
              </h1>
              <p>{t("interviewSubtitle")}</p>
            </div>

            <button
              className="pill"
              aria-label={t("language")}
              onClick={() => setSheet("lang")}
            >
              <Icon name="translate" size={13} />
              {lang.code.toUpperCase()}
              <Icon name="down" size={13} />
            </button>

            <button
              className="pill dim"
              onClick={() => setSheet("help")}
            >
              <Icon name="help" size={13} />
              {t("help")}
            </button>
          </div>

          <div className="progress-text">
            <span>{title}</span>
            <span>
              {t("stepOf", {
                n: step,
                total: STEPS.length,
              })}
            </span>
          </div>

          <div className="bars" aria-hidden="true">
            {STEPS.map((s, i) => (
              <i
                key={s}
                className={
                  isFilled(i + 1)
                    ? "full"
                    : isCurrent(i + 1)
                      ? "now"
                      : ""
                }
              />
            ))}
          </div>
        </header>

        <div
          className="chat"
          role="log"
          aria-live="polite"
          aria-busy={!session}
        >
          {linkStatus === "loading" ? (
            <InterviewLinkMessage
              title="Loading your interview"
              message="Please wait while we verify your invitation."
              role="status"
            />
          ) : linkStatus === "expired" ? (
            <InterviewLinkMessage
              title="This link has expired"
              message="Please request a new invitation."
              role="alert"
            />
          ) : linkStatus === "error" ? (
            <InterviewLinkMessage
              title="We couldn't open your interview"
              message={linkError || "Please try opening your invitation again."}
              role="alert"
            />
          ) : !session ? (
            <Dots />
          ) : done ? (
            <>
              <section className="done">
                <div className="done-tick">
                  <Icon name="check" size={24} />
                </div>

                <h2>{t(justDone ? "thanks" : "already")}</h2>

                <p>
                  {INTERVIEW.role} ·{" "}
                  {t("doneOn", {
                    date: new Intl.DateTimeFormat(
                      `${lang.tag}-u-nu-latn`,
                      {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      }
                    ).format(session.doneAt!),
                  })}
                </p>
              </section>

              {bubble("status", t(justDone ? "msgThanks" : "msgAlready"))}
              {bubble("shared", t("msgShared"))}

              <button className="link" onClick={restart}>
                {t("newPerson")}
              </button>
            </>
          ) : !welcomeDone ? (
            <StartScreen
              t={t}
              onStart={() => setWelcomeDone(true)}
            />
          ) : !languageChosen ? (
            <LanguageScreen
              t={t}
              onSelect={chooseLanguage}
            />
          ) : !started ? (
            <VoiceCheckScreen
              language={lang.name}
              englishLanguage={ENGLISH_LANGUAGE_NAMES[lang.code]}
              t={t}
              onPlaySound={() => speak.say(plain(t("volumeSample")))}
              onRetry={() => speak.say(plain(t("volumeRetry")))}
              onConfirm={start}
            />
          ) : !cameraVerified ? (
            <CameraVerification
              t={t}
              onVerificationChange={setCameraCheckPassed}
              onContinue={() => setCameraVerified(true)}
            />
          ) : !jobDetailsConfirmed ? (
            <JobDetailsScreen
              t={t}
              language={lang.code}
              onContinue={continueToFirstQuestion}
            />
          ) : (
            <>
              {answered.map((q) => (
                <div className="turn" key={q.id}>
                  {ask(q)}
                  <Reply
                    q={q}
                    a={answers[q.id]}
                    t={t}
                    locale={lang.tag}
                  />
                </div>
              ))}

              {!sending &&
                answered.length > 0 &&
                !typing &&
                !review &&
                !editing && (
                  <button className="undo" onClick={undo}>
                    <Icon name="undo" size={15} />
                    {t("change")}
                  </button>
                )}

              {typing ? (
                <Dots />
              ) : activeQuestion ? (
                <>
                  {ask(activeQuestion)}
                  {activeQuestion.type === "choice" && (
                    <Composer
                      key={`answer-${activeQuestion.id}`}
                      q={activeQuestion}
                      t={t}
                      language={lang.code}
                      questionAudioEnded={
                        questionAudioEndedKey === `${lang.code}:${activeQuestion.id}`
                      }
                      speakPrompt={() => {
                        speak.say(plain(t("quietEnvironmentPrompt")));
                      }}
                      onAnswer={(a) => answer(activeQuestion, a)}
                    />
                  )}
                </>
              ) : review ? (
                bubble(
                  "review",
                  t("reviewPrompt"),
                  (
                    <ReviewAnswers
                      answers={answers}
                      t={t}
                      onEdit={editAnswer}
                    />
                  )
                )
              ) : (
                bubble("review", t("reviewPrompt"))
              )}
            </>
          )}

          <div ref={end} className="end" />
        </div>

        {session &&
          !done &&
          started &&
          jobDetailsConfirmed &&
          !typing &&
          activeQuestion?.type !== "choice" && (
            <footer className="tray">
              {activeQuestion ? (
                <Composer
                  key={`answer-${activeQuestion.id}`}
                  q={activeQuestion}
                  t={t}
                  language={lang.code}
                  questionAudioEnded={
                    questionAudioEndedKey === `${lang.code}:${activeQuestion.id}`
                  }
                  speakPrompt={() => {
                    speak.say(plain(t("quietEnvironmentPrompt")));
                  }}
                  onAnswer={(a) => answer(activeQuestion, a)}
                />
              ) : (
                <>
                  {sendError && (
                    <div
                      className="upload-error"
                      role="alert"
                      aria-live="assertive"
                    >
                      <Icon name="mic" size={24} />
                      <span>{t("uploadFailure")}</span>
                    </div>
                  )}

                  <button
                    className="primary"
                    disabled={sending}
                    onClick={submit}
                  >
                    {t(sending ? "sending" : sendError ? "retryUpload" : "looksRight")}
                  </button>
                </>
              )}
            </footer>
          )}

        {sheet && (
          <Sheet
            title={t(sheet === "lang" ? "language" : "help")}
            closeLabel={t("close")}
            onClose={() => setSheet(null)}
          >
            {sheet === "lang" ? (
              languageGrid
            ) : (
              <>
                <p className="help-text">{t("voiceHelp")}</p>

                {HELP_PHONE && (
                  <a className="primary" href={`tel:${HELP_PHONE}`}>
                    {t("call")}
                  </a>
                )}
              </>
            )}
          </Sheet>
        )}
      </main>
    </div>
  );
}

function Incoming({
  text,
  children,
}: {
  text: string;
  children?: ReactNode;
}) {
  return (
    <div className="in">
      <div className="who">
        <img
          src="/maaya.png"
          alt=""
          width={28}
          height={28}
        />
        <b>Maaya</b>
      </div>

      <p>{rich(text)}</p>

      {children}
    </div>
  );
}

function InterviewLinkMessage({
  title,
  message,
  role,
}: {
  title: string;
  message: string;
  role: "status" | "alert";
}) {
  return (
    <section className="welcome" role={role}>
      <div className="welcome-content">
        <div className="welcome-mark">
          <img src="/logo.svg" alt="" width={42} height={42} />
        </div>
        <h2>{title}</h2>
        <p className="welcome-intro">{message}</p>
        <div className="welcome-meta">
          <div className="welcome-meta-item">
            <span>Company</span>
            <strong>{COMPANY}</strong>
          </div>
          <div className="welcome-meta-item">
            <span>Role</span>
            <strong>{INTERVIEW.role}</strong>
          </div>
        </div>
      </div>
    </section>
  );
}

function StartScreen({
  t,
  onStart,
}: {
  t: T;
  onStart: () => void;
}) {
  return (
    <section className="welcome">
      <div className="welcome-content">
        <div className="welcome-mark">
          <img src="/logo.svg" alt="" width={42} height={42} />
        </div>

        <h2>{t("tapToStart")}</h2>
        <p className="welcome-intro">{t("startIntro")}</p>

        <button
          className="welcome-start"
          type="button"
          onClick={onStart}
        >
          {t("startInterview")}
          <span aria-hidden="true">&rarr;</span>
        </button>

        <div className="welcome-meta">
          <div className="welcome-meta-item">
            <span>{t("companyLabel")}</span>
            <strong>{COMPANY}</strong>
          </div>

          <div className="welcome-meta-item">
            <span>{t("roleLabel")}</span>
            <strong>{INTERVIEW.role}</strong>
          </div>
        </div>
      </div>

      <div className="volume-pill">
        <Icon name="speaker" size={16} />
        {t("volumeHint")}
      </div>
    </section>
  );
}

function LanguageScreen({
  t,
  onSelect,
}: {
  t: T;
  onSelect: (code: string) => void;
}) {
  return (
    <section className="language-screen">
      <Incoming text={t("languageQuestion")} />

      <div className="language-options">
        {LANGUAGES.map((item) => (
          <button
            key={item.code}
            className="language-option"
            lang={item.code}
            type="button"
            onClick={() => onSelect(item.code)}
          >
            <span className="language-symbol" aria-hidden="true">
              {item.name.slice(0, 1)}
            </span>

            <span className="language-name">
              <b>{item.name}</b>
              <small>{ENGLISH_LANGUAGE_NAMES[item.code]}</small>
            </span>
          </button>
        ))}
      </div>

      <p className="language-hint">{t("languageHint")}</p>
    </section>
  );
}

function JobDetailsScreen({
  t,
  onContinue,
  language,
}: {
  t: T;
  onContinue: () => void;
  language: string;
}) {
  const rows: { label: string; value: string }[] = [
    { label: t("companyLabel"), value: COMPANY },
    { label: t("roleLabel"), value: INTERVIEW.role },
    { label: t("locationLabel"), value: INTERVIEW.location },
    { label: t("salaryLabel"), value: INTERVIEW.salary },
    { label: t("shiftLabel"), value: INTERVIEW.shift },
  ].filter((row) => row.value);

  const detailsIntro =
    language === "en"
      ? t("jobDetailsIntro")
      : t("interviewIntro", { role: INTERVIEW.role });

  return (
    <section className="job-details-screen">
      <Incoming text={detailsIntro} />
      <div className="job-details-card">
        {rows.map((row) => (
          <div className="job-details-row" key={row.label}>
            <small>{row.label}</small>
            <strong>{row.value}</strong>
          </div>
        ))}
      </div>
      <button
        className="job-details-continue"
        type="button"
        onClick={onContinue}
      >
        {t("looksRight")}
        <span aria-hidden="true">&rarr;</span>
      </button>
    </section>
  );
}

function VoiceCheckScreen({
  language,
  englishLanguage,
  t,
  onPlaySound,
  onRetry,
  onConfirm,
}: {
  language: string;
  englishLanguage: string;
  t: T;
  onPlaySound: () => void;
  onRetry: () => void;
  onConfirm: () => void;
}) {
  const [played, setPlayed] = useState(false);
  const [retry, setRetry] = useState(false);

  return (
    <section className="voice-check">
      <div className="out voice-check-language">
        <div>
          {language}
          <small>{englishLanguage}</small>
        </div>
      </div>

      <Incoming text={t("voiceCheckIntro", { language: englishLanguage })} />

      <div className="sound-check-card">
        <button
          className="sound-play"
          type="button"
          onClick={() => {
            onPlaySound();
            setPlayed(true);
            setRetry(false);
          }}
        >
          <span className="sound-wave" aria-hidden="true">
            {Array.from({ length: 29 }, (_, i) => (
              <i key={i} />
            ))}
          </span>

          <span>{t("playSound")}</span>
        </button>

        <p>{retry ? t("volumeRetry") : t("couldHear")}</p>
      </div>

      <div className="voice-check-actions">
        <button
          type="button"
          disabled={!played}
          onClick={() => {
            setPlayed(false);
            setRetry(true);
            onRetry();
          }}
        >
          × {t("no")}
        </button>

        <button
          type="button"
          disabled={!played}
          onClick={onConfirm}
        >
          ✓ {t("yes")}
        </button>
      </div>
    </section>
  );
}

function ReviewAnswers({
  answers,
  t,
  onEdit,
}: {
  answers: Record<string, Answer>;
  t: T;
  onEdit: (q: Question) => void;
}) {
  return (
    <div className="review-card">
      {QUESTIONS.map((q) => {
        const answer = answers[q.id];
        const label = t(STEPS[q.step - 1]);

        const option =
          q.type === "choice"
            ? q.options.find((item) => item.id === answer?.text)
            : undefined;

        return (
          <div className="review-row" key={q.id}>
            <div className="review-head">
              <span>{label}</span>

              <button
                type="button"
                className="review-edit"
                aria-label={`${t("edit")} ${label}`}
                onClick={() => onEdit(q)}
              >
                {t("edit")}
              </button>
            </div>

            {answer?.audio ? (
              <>
                {answer.text && (
                  <div className="review-value" dir="auto">
                    {answer.text}
                  </div>
                )}

                <p className="review-audio-label">{t("voice")}</p>

                <VoicePlayer
                  blob={answer.audio}
                  label={t("voice")}
                />
              </>
            ) : (
              <div className="review-value">
                {option ? t(option.label) : answer?.text}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * Candidate's chat reply.
 * Only the recognized text is displayed here.
 * The original audio is still retained in the answer for review and submission.
 */
function Reply({
  q,
  a,
  t,
  locale,
}: {
  q: Question;
  a: Answer;
  t: T;
  locale: string;
}) {
  let body: ReactNode;

  if (q.type === "choice") {
    const option = q.options.find((o) => o.id === a.text);

    body = option ? `${option.icon} ${t(option.label)}` : "";
  } else {
    body = a.text ? <p dir="auto">{a.text}</p> : "";
  }

  return (
    <div className="out">
      <div dir="auto">{body}</div>

      <small>
        {new Intl.DateTimeFormat(`${locale}-u-nu-latn`, {
          hour: "numeric",
          minute: "2-digit",
        }).format(a.at)}

        <Icon name="check" size={14} />
      </small>
    </div>
  );
}

const Dots = () => (
  <div className="in dots" aria-hidden="true">
    <i />
    <i />
    <i />
  </div>
);

const Verified = () => (
  <svg
    width="15"
    height="15"
    viewBox="0 0 24 24"
    aria-hidden="true"
  >
    <path
      fill="#3b82f6"
      d="m12 0 3 2.600 3.900-.5 1.200 3.800 3.500 1.900-1.100 3.800 1.500 3.700-3.200 2.300-.5 4-4 .2L13.500 24 12 23.200 10.500 24l-2.800-2.200-4-.2-.5-4L0 15.300l1.500-3.700L.4 7.800l3.500-1.900L5.100 2.100 9 2.600z"
    />

    <path
      fill="none"
      stroke="#000"
      strokeWidth="2.500"
      strokeLinecap="round"
      strokeLinejoin="round"
      d="m7.500 12.300 3 3 6-6.300"
    />
  </svg>
);

/**
 * Reads Maaya's messages using Sarvam streaming Text-to-Speech.
 *
 * - Streams MP3 audio directly from the Next.js TTS API.
 * - Reads audio chunks as they arrive.
 * - Queues chunks until the browser is ready to append them.
 * - Stops previous speech when new speech starts.
 * - Uses browser speech synthesis as a fallback, up to 3 attempts.
 * - Preserves the existing say() and stop() interface.
 */
function useSarvamSpeech(language: string) {
  const [speaking, setSpeaking] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const mediaSourceRef = useRef<MediaSource | null>(null);
  const sourceBufferRef = useRef<SourceBuffer | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const requestId = useRef(0);

  const queueRef = useRef<ArrayBuffer[]>([]);
  const streamEndedRef = useRef(false);
  const fallbackAttemptsRef = useRef(0);

  function stop() {
    setSpeaking(false);
    requestId.current++;

    abortRef.current?.abort();
    abortRef.current = null;

    // Stop any browser speech fallback from a previous request.
    if (
      typeof window !== "undefined" &&
      "speechSynthesis" in window
    ) {
      window.speechSynthesis.cancel();
    }

    queueRef.current = [];
    streamEndedRef.current = false;

    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.removeAttribute("src");
      audioRef.current.load();
      audioRef.current = null;
    }

    const mediaSource = mediaSourceRef.current;

    mediaSourceRef.current = null;
    sourceBufferRef.current = null;

    if (mediaSource?.readyState === "open") {
      try {
        mediaSource.endOfStream();
      } catch {
        // MediaSource may already be closing.
      }
    }

    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  }

  function processQueue(id: number) {
    if (requestId.current !== id) return;

    const sourceBuffer = sourceBufferRef.current;
    const mediaSource = mediaSourceRef.current;

    if (!sourceBuffer || sourceBuffer.updating) return;

    const nextChunk = queueRef.current.shift();

    if (nextChunk) {
      try {
        sourceBuffer.appendBuffer(nextChunk);
      } catch (error) {
        console.error("Sarvam audio chunk error:", error);
      }

      return;
    }

    if (
      streamEndedRef.current &&
      mediaSource?.readyState === "open"
    ) {
      try {
        mediaSource.endOfStream();
      } catch (error) {
        console.error("Sarvam stream ending error:", error);
      }
    }
  }

  function playBrowserFallback(text: string, id: number) {
    if (
      requestId.current !== id ||
      typeof window === "undefined" ||
      !("speechSynthesis" in window) ||
      fallbackAttemptsRef.current >= 3
    ) {
      if (requestId.current === id) {
        setSpeaking(false);
      }
      return;
    }

    fallbackAttemptsRef.current++;

    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(text);

    utterance.lang =
      language === "en" ? "en-IN" : `${language}-IN`;

    utterance.onend = () => {
      if (requestId.current === id) {
        setSpeaking(false);
      }
    };

    utterance.onerror = () => {
      if (requestId.current === id) {
        setSpeaking(false);
      }
    };

    window.speechSynthesis.speak(utterance);
  }

  async function generateAndPlay(text: string, id: number) {
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const apiBase =
        process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, "").replace(
          /\/api$/,
          ""
        ) || "";

      const response = await fetch(`${apiBase}/api/tts`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          text,
          language,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const error = await response.json().catch(() => null);

        throw new Error(
          error?.error || `Sarvam TTS failed: ${response.status}`
        );
      }

      if (!response.body) {
        throw new Error("Sarvam audio stream is unavailable.");
      }

      if (requestId.current !== id) return;

      if (
        typeof MediaSource === "undefined" ||
        !MediaSource.isTypeSupported("audio/mpeg")
      ) {
        throw new Error("This browser does not support MP3 streaming.");
      }

      const mediaSource = new MediaSource();
      mediaSourceRef.current = mediaSource;

      const audio = new Audio();
      audioRef.current = audio;

      const audioUrl = URL.createObjectURL(mediaSource);
      objectUrlRef.current = audioUrl;

      audio.src = audioUrl;
      audio.preload = "auto";

      audio.onended = () => {
        if (requestId.current === id) {
          stop();
        }
      };

      audio.onerror = () => {
        console.error("Sarvam audio playback failed:", audio.error);
      };

      mediaSource.addEventListener(
        "sourceopen",
        async () => {
          if (requestId.current !== id) return;

          try {
            const sourceBuffer = mediaSource.addSourceBuffer("audio/mpeg");

            sourceBufferRef.current = sourceBuffer;

            sourceBuffer.addEventListener("updateend", () => {
              processQueue(id);
            });

            sourceBuffer.addEventListener("error", () => {
              console.error("Sarvam SourceBuffer error.");
            });

            // Read the network stream as audio chunks arrive.
            const reader = response.body!.getReader();

            let playbackStarted = false;

            while (requestId.current === id) {
              const { done, value } = await reader.read();

              if (done) break;

              if (value?.byteLength) {
                const chunk = value.buffer.slice(
                  value.byteOffset,
                  value.byteOffset + value.byteLength
                ) as ArrayBuffer;

                queueRef.current.push(chunk);
                processQueue(id);

                // Start playback when the first audio chunk arrives.
                if (!playbackStarted) {
                  playbackStarted = true;

                  void audio.play().catch((error) => {
                    console.error(
                      "Audio playback could not start:",
                      error
                    );

                    playBrowserFallback(text, id);
                  });
                }
              }
            }

            if (requestId.current !== id) return;

            streamEndedRef.current = true;
            processQueue(id);
          } catch (error) {
            if (requestId.current === id) {
              console.error(
                "Sarvam streaming playback error:",
                error
              );

              stop();
              playBrowserFallback(text, requestId.current);
            }
          }
        },
        { once: true }
      );
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        return;
      }

      if (requestId.current !== id) return;

      console.error("Sarvam TTS error:", error);

      playBrowserFallback(text, id);
    }
  }

  function say(text: string): boolean {
    if (!text.trim()) return false;

    stop();

    const id = requestId.current;

    setSpeaking(true);

    void generateAndPlay(text, id);

    return true;
  }

  useEffect(() => {
    return () => stop();
  }, []);

  return {
    available: true,
    speaking,
    stop,
    say,
  };
}
