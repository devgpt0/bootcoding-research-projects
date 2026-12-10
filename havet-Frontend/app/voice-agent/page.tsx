import { redirect } from "next/navigation";

// The interview now starts from the homepage after OTP verification.
export default function LegacyVoiceAgentPage() {
  redirect("/");
}
