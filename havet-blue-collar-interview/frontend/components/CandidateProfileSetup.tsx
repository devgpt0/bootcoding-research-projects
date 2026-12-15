"use client";

import { useState } from "react";
import type { T } from "@/lib/i18n";
import { CITIES, type AgeRange, type Gender } from "@/lib/candidate-profile";
import styles from "./CandidateProfileSetup.module.css";

export type CandidateProfile = { gender: Gender; ageRange: AgeRange; locationPreference: string };

function apiUrl() {
  const base = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, "");
  if (!base) throw new Error("NEXT_PUBLIC_API_URL is not configured.");
  const url = new URL(base);
  const browserHost = window.location.hostname;
  if ((url.hostname === "localhost" || url.hostname === "127.0.0.1") && browserHost !== "localhost" && browserHost !== "127.0.0.1") url.hostname = browserHost;
  return url.toString().replace(/\/+$/, "");
}

export default function CandidateProfileSetup({ t, sessionToken, onComplete }: { t: T; sessionToken?: string; onComplete: (profile: CandidateProfile) => void }) {
  const [step, setStep] = useState(1);
  const [gender, setGender] = useState<Gender | null>(null);
  const [ageRange, setAgeRange] = useState<AgeRange | null>(null);
  const [city, setCity] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const genderOptions: Array<{ value: Gender; labelKey: "profileGenderMale" | "profileGenderFemale" | "profileGenderOther"; image: string }> = [
    { value: "male", labelKey: "profileGenderMale", image: "/avatars/male.svg" },
    { value: "female", labelKey: "profileGenderFemale", image: "/avatars/female.svg" },
    { value: "other", labelKey: "profileGenderOther", image: "/avatars/other.svg" },
  ];
  const cityLabelKeys = {
    Besa: "profileLocationBesa",
    "Civi Lines": "profileLocationCiviLines",
    Mihan: "profileLocationMihan",
    "Laxmi Nagar": "profileLocationLaxmiNagar",
  } as const;

  async function save() {
    if (!gender || !ageRange || !city) return;
    const locationPreference = city;

    setSaving(true);
    setError("");
    try {
      const response = await fetch(`${apiUrl()}/candidate-flow/profile`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}) },
        body: JSON.stringify({ gender, ageRange, locationPreference }),
      });
      const payload = await response.json().catch(() => null) as unknown;
      if (!response.ok) throw new Error(typeof payload === "object" && payload && "message" in payload && typeof payload.message === "string" ? payload.message : t("profileSaveError"));
      onComplete({ gender, ageRange, locationPreference });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("profileSaveError"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className={styles.screen} aria-label={t("profileTitle")}> 
      <div className={styles.progress} aria-label={t("profileStepOf", { n: step, total: 3 })}>
        {[1, 2, 3].map((n) => <i key={n} className={n < step ? styles.complete : n === step ? styles.active : ""} />)}
      </div>
      {step === 1 && (
        <div className={styles.card}>
          <h2>{t("profileGenderTitle")}</h2>
          <p>{t("profileGenderHint")}</p>
          <div className={styles.genderGrid}>
            {genderOptions.map((option) => (
              <button key={option.value} type="button" className={`${styles.option} ${gender === option.value ? styles.selected : ""}`} onClick={() => setGender(option.value)}>
                <img src={option.image} alt="" />
                <span>{t(option.labelKey)}</span>
              </button>
            ))}
          </div>
          <div className={`${styles.actions} ${step === 1 ? styles.firstActions : ""}`}>
            <button type="button" className={styles.continueButton} disabled={!gender} onClick={() => setStep(2)}>{t("profileContinue")}</button>
          </div>
        </div>
      )}
      {step === 2 && (
        <div className={styles.card}>
          <h2>{t("profileAgeTitle")}</h2>
          <p>{t("profileAgeHint")}</p>
          <div className={styles.ageList}>
            {(["19-25", "26-35", "36-45"] as AgeRange[]).map((value) => (
              <button key={value} type="button" className={`${styles.ageOption} ${ageRange === value ? styles.selected : ""}`} onClick={() => setAgeRange(value)}>
                <span>{t(value === "19-25" ? "profileAge1925" : value === "26-35" ? "profileAge2635" : "profileAge3645")}</span><i className={styles.radio} />
              </button>
            ))}
          </div>
          <div className={styles.actions}>
            <button type="button" className={styles.backButton} onClick={() => setStep(1)}>‹</button>
            <button type="button" className={styles.continueButton} disabled={!ageRange} onClick={() => setStep(3)}>{t("profileContinue")}</button>
          </div>
        </div>
      )}
      {step === 3 && (
        <div className={styles.card}>
          <h2>{t("profileLocationTitle")}</h2>
          <p>{t("profileLocationHint")}</p>
          <div className={styles.locationList}>
            {CITIES.map((item) => (
              <button
                key={item}
                type="button"
                className={`${styles.locationOption} ${city === item ? styles.selected : ""}`}
                onClick={() => setCity(item)}
              >
                <span>{t(cityLabelKeys[item])}</span><i className={styles.radio} />
              </button>
            ))}
          </div>
          {error && <p className={styles.error} role="alert">{error}</p>}
          <div className={styles.actions}>
            <button type="button" className={styles.backButton} onClick={() => setStep(2)}>‹</button>
            <button type="button" className={styles.continueButton} disabled={!city || saving} onClick={() => void save()}>{saving ? t("profileSaving") : t("profileContinue")}</button>
          </div>
        </div>
      )}
    </section>
  );
}
