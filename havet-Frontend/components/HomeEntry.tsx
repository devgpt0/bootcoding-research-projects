"use client";

import { useEffect, useState, type ReactNode } from "react";
import Chat from "@/components/Chat";
import PhoneOtpFlow from "@/components/PhoneOtpFlow";

export default function HomeEntry({
  sessionTokenFromUrl,
  children,
}: {
  sessionTokenFromUrl: string | null;
  children: ReactNode;
}) {
  const [storedToken, setStoredToken] = useState<string | null>(null);
  const [storageChecked, setStorageChecked] = useState(sessionTokenFromUrl !== null);
  const [storageError, setStorageError] = useState(false);

  useEffect(() => {
    if (sessionTokenFromUrl !== null) return;

    try {
      setStoredToken(window.sessionStorage.getItem("candidate_session_token"));
    } catch {
      setStorageError(true);
    }
    setStorageChecked(true);
  }, [sessionTokenFromUrl]);

  if (sessionTokenFromUrl !== null) {
    return <PhoneOtpFlow sessionToken={sessionTokenFromUrl} />;
  }

  if (!storageChecked) {
    return <Chat linkStatus="loading" />;
  }

  if (storedToken) {
    return <PhoneOtpFlow sessionToken={storedToken} />;
  }

  if (storageError) {
    return (
      <Chat
        linkStatus="error"
        linkError="This browser could not read your saved invitation. Please reopen the invitation link."
      />
    );
  }

  return children;
}
