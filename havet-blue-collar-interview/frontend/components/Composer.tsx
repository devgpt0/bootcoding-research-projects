"use client";

import type { CSSProperties } from "react";
import type { T } from "@/lib/i18n";
import type { Answer, Question } from "@/lib/questions";
import Icon from "./Icon";
import { useRecorder, VoiceAnswerPlayer } from "./Voice";

type Props = {
  q: Question;
  t: T;
  language: string;
  questionAudioEnded?: boolean;
  speakPrompt: () => void;
  onAnswer: (a: Omit<Answer, "at">) => void;
};

export default function Composer({ q, t, language, questionAudioEnded = false, speakPrompt, onAnswer }: Props) {
  if (q.type === "choice") {
    return (
      <div className="choices location-choice-actions" aria-live="polite">
        {q.options.map((option) => (
          <button
            key={option.id}
            className="choice"
            type="button"
            aria-label={t(option.label)}
            onClick={() => onAnswer({ text: option.id })}
          >
            <span aria-hidden="true">{option.icon}</span>
            {t(option.label)}
          </button>
        ))}
      </div>
    );
  }

  return (
    <VoiceInput
      t={t}
      language={language}
      questionAudioEnded={questionAudioEnded}
      speakPrompt={speakPrompt}
      onAnswer={onAnswer}
      transcribe={q.transcribe === true}
    />
  );
}

function VoiceInput({
  t,
  language,
  questionAudioEnded,
  speakPrompt,
  onAnswer,
  transcribe,
}: Pick<Props, "t" | "language" | "onAnswer" | "questionAudioEnded" | "speakPrompt"> & { transcribe: boolean }) {
  const rec = useRecorder(language, transcribe, speakPrompt);

  if (rec.status === "permission") {
    return (
      <section className="mic-permission" aria-labelledby="mic-permission-title">
        <div className="mic-permission-picture" aria-hidden="true">
          <Icon name="mic" size={48} />
          <span className="mic-permission-wave mic-permission-wave-one" />
          <span className="mic-permission-wave mic-permission-wave-two" />
        </div>
        <h2 id="mic-permission-title">{t("micPermissionTitle")}</h2>
        <p>{t("micPermissionDescription")}</p>
        <button className="voice-permission-button" type="button" aria-label={t("micPermissionAction")} onClick={() => void rec.allowMicrophone()}>
          <Icon name="mic" size={24} />{t("micPermissionAction")}
        </button>
      </section>
    );
  }

  if (rec.status === "requesting") {
    return <p className="voice-live-status" role="status" aria-live="polite">{t("micChecking")}</p>;
  }

  if (rec.status === "error") {
    const messageKey = rec.errorKey ?? "micGenericError";
    return (
      <section className="voice-error-card" role="alert" aria-live="assertive">
        <span className="voice-error-icon" aria-hidden="true"><Icon name="mic" size={30} /></span>
        <p>{t(messageKey)}</p>
        <button className="voice-retry-button" type="button" aria-label={t("micRetry")} onClick={() => void rec.start()}>
          {t("micRetry")}
        </button>
      </section>
    );
  }

  if (rec.status === "recording") {
    return (
      <section className="voice-card voice-card-recording" aria-live="polite">
        <p className="voice-recording-status" role="status">{t("recordingSpeakNow")}</p>
        <div className="voice-waveform" aria-hidden="true" style={{ "--mic-level": rec.level } as CSSProperties}>
          {Array.from({ length: 17 }, (_, index) => (
            <i
              className={`wave-bar wave-bar-${index % 5}`}
              key={index}
              style={{ "--bar-height": `${8 + rec.level * (18 + (index % 5) * 7)}px` } as CSSProperties}
            />
          ))}
        </div>
        <button className="voice-stop-button" type="button" aria-label={t("stopRecording")} onClick={rec.stop}>
          <Icon name="stop" size={25} />
        </button>
      </section>
    );
  }

  if (rec.status === "confirm" || rec.status === "transcribing") {
    return (
      <section className="voice-card voice-card-ready" aria-live="polite">
        <p className="voice-recorded-title" role="status">
          {rec.status === "transcribing" ? t("transcribing") : t("answerRecorded")}
        </p>
        {rec.text && <p className="transcript-preview" dir="auto">{rec.text}</p>}
        {rec.transcriptionFailed && <p className="voice-transcript-note">{t("transcriptUnavailable")}</p>}
        {rec.blob && <VoiceAnswerPlayer blob={rec.blob} label={t("playAnswer")} />}
        <button
          className="voice-send-button"
          type="button"
          aria-label={t("sendAnswer")}
          disabled={!rec.blob || rec.status === "transcribing"}
          onClick={() => rec.blob && onAnswer({ audio: rec.blob, text: rec.text })}
        >
          <Icon name="check" size={29} />{t("sendAnswer")}
        </button>
        <button className="voice-again-button" type="button" aria-label={t("recordAgain")} onClick={() => void rec.start()}>
          {t("recordAgain")}
        </button>
      </section>
    );
  }

  return (
    <section className="voice-idle" aria-live="polite">
      <button
        type="button"
        className={`voice-start-button${questionAudioEnded ? " is-ready" : ""}`}
        aria-label={t("tapToSpeak")}
        onClick={() => void rec.start()}
      >
        <Icon name="mic" size={34} />
      </button>
      <p className="voice-start-label">{t("tapToSpeak")}</p>
    </section>
  );
}
