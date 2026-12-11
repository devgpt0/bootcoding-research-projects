import type { ReactNode } from "react";
import PhoneOtpFlow from "@/components/PhoneOtpFlow";

export default function HomeEntry({
  sessionTokenFromUrl,
  children,
}: {
  sessionTokenFromUrl: string | null;
  children: ReactNode;
}) {
  if (sessionTokenFromUrl !== null) {
    return <PhoneOtpFlow sessionToken={sessionTokenFromUrl} />;
  }

  return children;
}
