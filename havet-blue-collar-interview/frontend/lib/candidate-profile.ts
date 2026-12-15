export type AgeRange = "19-25" | "26-35" | "36-45";
export type Gender = "male" | "female" | "other";

// Temporary hardcoded location configuration. Move to admin-managed storage later.
export const CITIES = [
  "Besa",
  "Civi Lines",
  "Mihan",
  "Laxmi Nagar",
] as const;
