"use client";

import type { T } from "@/lib/i18n";
import type { Answer, Question } from "@/lib/questions";
import Icon from "./Icon";
import { useRecorder, VoiceBar } from "./Voice";

type Props = { q: Question; t: T; locale: string; onAnswer: (a: Omit<Answer, "at">) => void };

export default function Composer({ q, t, locale, onAnswer }: Props) {
  if (q.type === "choice") {
    return (
      <div className="choices">
        {q.options.map((option) => (
          <button key={option.id} className="choice" onClick={() => onAnswer({ text: option.id })}>
            <span aria-hidden="true">{option.icon}</span>{t(option.label)}
          </button>
        ))}
      </div>
    );
  }

  return <VoiceInput q={q} t={t} locale={locale} onAnswer={onAnswer} />;
}

function VoiceInput({ q, t, locale, onAnswer }: Pick<Props, "q" | "t" | "locale" | "onAnswer">) {
  const showTranscript = q.id === "fullName" || q.id === "experience";
  // Recognition follows the selected UI language for every spoken answer. Long
  // scenario answers remain audio-only in the saved interview, as before.
  const rec = useRecorder(locale, true);

  if (rec.status === "recording" || rec.blob) {
    return <VoiceBar rec={rec} t={t} onSend={(audio, transcript, duration) => onAnswer({
      audio,
      duration,
      ...(showTranscript && transcript ? { text: transcript } : {}),
    })} />;
  }

  return (
    <>
      {rec.error && <p className="error" role="alert">{t("micUnavailable")}</p>}
      <div className="voice-only">
        <button type="button" className="round" aria-label={t("record")}
          disabled={rec.status === "asking"} onClick={rec.start}>
          <Icon name="mic" size={24} />
        </button>
      </div>
    </>
  );
}
