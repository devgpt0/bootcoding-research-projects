"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./assessment.module.css";

type AssessmentQuestion = {
  id: number;
  prompt: string;
  options: string[];
};

type SavedAnswer = {
  question: string;
  answer: string;
};

type Assessment = {
  name: string;
  role: string;
  company: string;
  questions: AssessmentQuestion[];
  answers: SavedAnswer[];
};

const API_URL = (
  process.env.NEXT_PUBLIC_API_URL ||
  (process.env.NODE_ENV === "development" ? "http://127.0.0.1:8000" : undefined)
)?.replace(/\/+$/, "");

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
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

function getErrorMessage(payload: unknown, fallback: string) {
  if (!isRecord(payload)) return fallback;
  const message = payload.message ?? payload.detail;
  if (typeof message === "string" && message.trim()) return message;
  if (Array.isArray(message) && message.length) return message.join(", ");
  return fallback;
}

function parseAssessment(payload: unknown): Assessment {
  if (
    !isRecord(payload) ||
    typeof payload.role !== "string" ||
    typeof payload.company !== "string" ||
    !Array.isArray(payload.questions) ||
    !Array.isArray(payload.answers)
  ) {
    throw new Error("The backend returned an invalid assessment.");
  }

  const questions = payload.questions.map((question): AssessmentQuestion => {
    if (
      !isRecord(question) ||
      typeof question.id !== "number" ||
      typeof question.prompt !== "string" ||
      !Array.isArray(question.options) ||
      !question.options.every((option) => typeof option === "string")
    ) {
      throw new Error("The backend returned an invalid assessment question.");
    }
    return {
      id: question.id,
      prompt: question.prompt,
      options: question.options,
    };
  });

  const answers = payload.answers.map((answer): SavedAnswer => {
    if (
      !isRecord(answer) ||
      typeof answer.question !== "string" ||
      typeof answer.answer !== "string"
    ) {
      throw new Error("The backend returned invalid saved answers.");
    }
    return { question: answer.question, answer: answer.answer };
  });

  if (answers.length > questions.length) {
    throw new Error("The backend returned more answers than questions.");
  }

  return {
    name: typeof payload.name === "string" ? payload.name : "",
    role: payload.role,
    company: payload.company,
    questions,
    answers,
  };
}

async function requestJson(path: string, init?: RequestInit) {
  const response = await fetch(`${getApiUrl()}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...init?.headers,
    },
    cache: "no-store",
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(
      getErrorMessage(payload, `Backend request failed (${response.status}).`),
    );
  }
  return payload;
}

export default function VoiceAgentAssessment({ code }: { code: string }) {
  const [assessment, setAssessment] = useState<Assessment | null>(null);
  const [started, setStarted] = useState(false);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState("");
  const [speechError, setSpeechError] = useState("");
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const fallbackAttemptsRef = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");

    void (async () => {
      try {
        const response = await fetch(
          `${getApiUrl()}/candidate-flow/assessment/${encodeURIComponent(code)}`,
          { cache: "no-store", signal: controller.signal },
        );
        const payload: unknown = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(
            getErrorMessage(payload, `Assessment could not be loaded (${response.status}).`),
          );
        }
        const loaded = parseAssessment(payload);
        setAssessment(loaded);
        setQuestionIndex(loaded.answers.length);
      } catch (loadError) {
        if (!controller.signal.aborted) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Assessment could not be loaded.",
          );
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();

    return () => controller.abort();
  }, [code]);

  useEffect(
    () => () => {
      audioRef.current?.pause();
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
    window.speechSynthesis.cancel();
  }
      }
    },
    [],
  );

  // function speakWithBrowserFallback(text: string): boolean {
  //   if (typeof window === "undefined" || !("speechSynthesis" in window)) {
  //     return false;
  //   }
  //   if (fallbackAttemptsRef.current >= 3) {
  //     return false;
  //   }

  //   fallbackAttemptsRef.current += 1;
  //   window.speechSynthesis.cancel();
  //   const utterance = new SpeechSynthesisUtterance(text);
  //   utterance.lang = "en-IN";
  //   window.speechSynthesis.speak(utterance);
  //   return true;
  // }

  function speakWithBrowserFallback(text: string): boolean {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return false;
  }

  if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
    window.speechSynthesis.cancel();
  }

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "en-IN";

  window.speechSynthesis.speak(utterance);
  return true;
}

  async function playQuestion(prompt: string) {
    setSpeechError("");
    audioRef.current?.pause();
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
    window.speechSynthesis.cancel();
  }
    }

    // Unlock/prepare the Audio element synchronously during the user gesture
    // so mobile browsers (iOS Safari / Android Chrome) allow playback after await.
    if (!audioRef.current) {
      audioRef.current = new Audio();
      audioRef.current.preload = "auto";
    }

    try {
      const ttsUrl = "/api/tts";
      const response = await fetch(ttsUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: prompt, language: "en" }),
      });
      if (!response.ok) {
        const payload: unknown = await response.json().catch(() => null);
        throw new Error(getErrorMessage(payload, "Question audio is unavailable."));
      }

      const url = URL.createObjectURL(await response.blob());
      audioUrlRef.current = url;
      if (!audioRef.current) {
        audioRef.current = new Audio();
      }
      const audio = audioRef.current;
      audio.src = url;
      await audio.play();
    } catch (playError) {
      if (playError instanceof DOMException && playError.name === "NotAllowedError") {
        setSpeechError("Tap 'Listen to question' to play audio on mobile.");
        return;
      }
      if (speakWithBrowserFallback(prompt)) {
        return;
      }

      setSpeechError(
        playError instanceof Error
          ? playError.message
          : "Could not play the spoken question.",
      );
    }
  }

  function startAssessment() {
    if (!assessment) return;
    setStarted(true);
    const current = assessment.questions[questionIndex];
    if (current) void playQuestion(current.prompt);
  }

  async function saveAnswer(answer: string) {
    if (!assessment || saving) return;
    setSaving(true);
    setError("");

    try {
      await requestJson(`/candidate-flow/assessment/${encodeURIComponent(code)}/answer`, {
        method: "POST",
        body: JSON.stringify({ index: questionIndex + 1, answer }),
      });
      const nextIndex = questionIndex + 1;
      setQuestionIndex(nextIndex);
      const nextQuestion = assessment.questions[nextIndex];
      if (nextQuestion) void playQuestion(nextQuestion.prompt);
    } catch (saveError) {
      setError(
        saveError instanceof Error ? saveError.message : "Your answer could not be saved.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function submitAssessment() {
    if (submitting) return;
    setSubmitting(true);
    setError("");
    try {
      await requestJson(`/candidate-flow/assessment/${encodeURIComponent(code)}/submit`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      setComplete(true);
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Your assessment could not be submitted.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  const question = assessment?.questions[questionIndex];

  return (
    <main className={styles.page}>
      {loading ? (
        <p className={styles.status}>Loading your verificationâ€¦</p>
      ) : error && !assessment ? (
        <section className={styles.statusCard} role="alert">
          <h1>Verification link unavailable</h1>
          <p>{error}</p>
        </section>
      ) : complete ? (
        <section className={styles.statusCard}>
          <div className={styles.check} aria-hidden="true">âœ“</div>
          <h1>Verification complete</h1>
          <p>Your answers have been submitted. Thank you.</p>
        </section>
      ) : assessment && !started ? (
        <section className={styles.resume}>
          <div className={styles.brandMark} aria-hidden="true">
            <img src="/logo.svg" alt="" />
          </div>
          <h1>Tap to resume</h1>
          <p className={styles.intro}>Continue from where you left off</p>
          <button className={styles.resumeButton} type="button" onClick={startAssessment}>
            Resume verification <span aria-hidden="true">â†’</span>
          </button>
          <div className={styles.meta}>
            <div>
              <span>Company</span>
              <strong>{assessment.company}</strong>
            </div>
            <div>
              <span>Role</span>
              <strong>{assessment.role}</strong>
            </div>
          </div>
          <p className={styles.volume}>ðŸ”Š &nbsp; Keep your volume high</p>
        </section>
      ) : assessment ? (
        <section className={styles.interview}>
          <header className={styles.header}>
            <span>{assessment.company}</span>
            <span>{question ? `${questionIndex + 1} / ${assessment.questions.length}` : "Ready to submit"}</span>
          </header>
          <div className={styles.progress} aria-hidden="true">
            <i style={{ width: `${(questionIndex / assessment.questions.length) * 100}%` }} />
          </div>

          {question ? (
            <div className={styles.questionPanel}>
              <p className={styles.agent}>Maaya Â· Voice agent</p>
              <h1>{question.prompt}</h1>
              <button
                className={styles.listenButton}
                type="button"
                onClick={() => void playQuestion(question.prompt)}
              >
                ðŸ”Š Listen to question
              </button>
              {speechError && <p className={styles.warning} role="alert">{speechError}</p>}
              <div className={styles.options}>
                {question.options.map((option) => (
                  <button
                    key={option}
                    type="button"
                    disabled={saving}
                    onClick={() => void saveAnswer(option)}
                  >
                    {option}
                  </button>
                ))}
              </div>
              {saving && <p className={styles.status}>Saving your answerâ€¦</p>}
            </div>
          ) : (
            <div className={styles.questionPanel}>
              <p className={styles.agent}>Maaya Â· Voice agent</p>
              <h1>Youâ€™ve answered all the questions.</h1>
              <p>Submit your responses to finish the verification.</p>
              <button
                className={styles.resumeButton}
                type="button"
                disabled={submitting}
                onClick={() => void submitAssessment()}
              >
                {submitting ? "Submittingâ€¦" : "Submit verification"}
                {!submitting && <span aria-hidden="true">â†’</span>}
              </button>
            </div>
          )}
          {error && <p className={styles.error} role="alert">{error}</p>}
        </section>
      ) : null}
    </main>
  );
}

