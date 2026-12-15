
"use client";

import type { T } from "@/lib/i18n";
import type { Answer, Question } from "@/lib/questions";
import Icon from "./Icon";
import { useRecorder, VoiceBar } from "./Voice";

type Props = {
  q: Question;
  t: T;
  language: string;
  onAnswer: (a: Omit<Answer, "at">) => void;
};

export default function Composer({ q, t, language, onAnswer }: Props) {
  if (q.type === "choice") {
    return (
      <div className="choices location-choice-actions">
        {q.options.map((option) => (
          <button
            key={option.id}
            className="choice"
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
      onAnswer={onAnswer}
    />
  );
}

function VoiceInput({
  t,
  language,
  onAnswer,
}: Pick<Props, "t" | "language" | "onAnswer">) {
  const rec = useRecorder(language);

  if (rec.status === "recording" || rec.blob) {
    return (
      <>
        {rec.blob && rec.text && (
          <div className="transcript-preview" dir="auto">
            {rec.text}
          </div>
        )}

        <VoiceBar
          rec={rec}
          t={t}
          onSend={(audio, text) => onAnswer({ audio, text })}
        />
      </>
    );
  }

  return (
    <>
      {rec.error && (
        <p className="error" role="alert">
          {t("micUnavailable")}
        </p>
      )}

      <div className="voice-only">
        <button
          type="button"
          className="round"
          aria-label={t("record")}
          disabled={rec.status === "asking"}
          onClick={rec.start}
        >
          <Icon name="mic" size={24} />
        </button>
      </div>
    </>
  );
}
