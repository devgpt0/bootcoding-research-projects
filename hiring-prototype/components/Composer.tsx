"use client";

import { useState, type FormEvent } from "react";
import type { T } from "@/lib/i18n";
import { cleanPhone, MAX_PICK, type Answer, type Question } from "@/lib/questions";
import Icon from "./Icon";
import { useRecorder, VoiceBar } from "./Voice";
import LiveVoice from "./LiveVoice";

type Props<Q = Question> = {
  q: Q;
  t: T;
  language?: string;
  role?: string;
  onAnswer: (a: Omit<Answer, "at">) => void;
};
type Of<K extends Question["type"]> = Extract<Question, { type: K }>;
const LIVE_LANGUAGES = new Set(["en", "hi", "mr"]);

/** The input area for the current question. Give it key={q.id} so it resets. */
export default function Composer({ q, t, language = "en", role = "Picker & Packer", onAnswer }: Props) {
  switch (q.type) {
    case "choice":
      return (
        <div className="choices">
          {q.options.map((o) => (
            <button key={o.id} className="choice" onClick={() => onAnswer({ text: o.id })}>
              <span aria-hidden="true">{o.icon}</span>{t(o.label)}
            </button>
          ))}
        </div>
      );
    case "shelf":
      return (
        <div className="shelves" dir="ltr">
          {q.shelves.map((s) => (
            <button key={s} className="shelf" onClick={() => onAnswer({ text: s })}>{s}</button>
          ))}
        </div>
      );
    case "pick":
      return <Pick q={q} t={t} onAnswer={onAnswer} />;
    default:
      return <TextInput q={q} t={t} language={language} role={role} onAnswer={onAnswer} />;
  }
}

function Pick({ q, t, onAnswer }: Props<Of<"pick">>) {
  const [counts, setCounts] = useState<Record<string, number>>(
    () => Object.fromEntries(q.items.map((i) => [i.id, 0])),
  );
  const change = (id: string, by: number) =>
    setCounts((c) => ({ ...c, [id]: Math.min(MAX_PICK, Math.max(0, c[id] + by)) }));

  return (
    <div className="pick">
      {q.items.map((i) => (
        <div className="pick-row" key={i.id}>
          <span className="pick-icon" aria-hidden="true">{i.icon}</span>
          <span className="pick-name">{t(i.label)}</span>
          <button className="step" aria-label={`${t("remove")}: ${t(i.label)}`}
            disabled={counts[i.id] === 0} onClick={() => change(i.id, -1)}>−</button>
          <output aria-live="polite">{counts[i.id]}</output>
          <button className="step" aria-label={`${t("add")}: ${t(i.label)}`}
            disabled={counts[i.id] === MAX_PICK} onClick={() => change(i.id, 1)}>+</button>
        </div>
      ))}
      <button className="primary" disabled={Object.values(counts).every((n) => n === 0)}
        onClick={() => onAnswer({ counts })}>{t("send")}</button>
    </div>
  );
}

function TextInput({ q, t, language = "en", role = "Picker & Packer", onAnswer }: Props<Of<"name" | "phone" | "voice">>) {
  const [text, setText] = useState("");
  const [phoneError, setPhoneError] = useState(false);
  const rec = useRecorder();

  const isPhone = q.type === "phone";
  const isVoice = q.type === "voice";
  const trimmed = text.trim();
  const label = t(isVoice ? "phMessage" : q.placeholder);
  const error = phoneError ? t("errPhone") : rec.error ? t("micError") : "";

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!isPhone) {
      if (trimmed.length >= 2) onAnswer({ text: trimmed });
      return;
    }
    const phone = cleanPhone(trimmed);
    if (phone) onAnswer({ text: phone });
    else setPhoneError(true);
  }

  if (rec.status === "recording" || rec.blob) {
    return <VoiceBar rec={rec} t={t} onSend={(audio) => onAnswer({ audio })} />;
  }

  return (
    <>
      {error && <p className="error" role="alert">{error}</p>}
      {isVoice && (LIVE_LANGUAGES.has(language) ? (
        <LiveVoice
          language={language as "en" | "hi" | "mr"}
          role={role}
          question={t(q.prompt).replaceAll("**", "")}
          t={t}
          onAnswer={(answer) => onAnswer({ text: answer })}
        />
      ) : (
        <p className="live-voice-note">{t("liveVoiceUnsupported")}</p>
      ))}
      <form className="composer" onSubmit={submit} noValidate>
        <input
          className="field" value={text} placeholder={label} aria-label={label} aria-invalid={phoneError}
          // Follows the typed text, but stays with the page direction while empty.
          dir={text ? "auto" : undefined}
          type={isPhone ? "tel" : "text"}
          autoComplete={isPhone ? "tel" : isVoice ? "off" : "name"}
          maxLength={isPhone ? 20 : isVoice ? 1000 : 80}
          enterKeyHint="send"
          onChange={(e) => { setText(e.target.value); setPhoneError(false); }}
        />
        {isVoice && !trimmed ? (
          <button type="button" className="round" aria-label={t("record")}
            disabled={rec.status === "asking"} onClick={rec.start}>
            <Icon name="mic" size={24} />
          </button>
        ) : (
          <button className="round" aria-label={t("send")} disabled={trimmed.length < 2}>
            <Icon name="send" size={22} />
          </button>
        )}
      </form>
    </>
  );
}
