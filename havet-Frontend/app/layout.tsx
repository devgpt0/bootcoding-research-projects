import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./interview.css";

export const metadata: Metadata = {
  title: "havet AI – Hire the engineer who did the work",
  description: "Pre-vetted AI engineers, tested on real work. Ranked shortlist in 7 days. Pay only on joining.",
};
export const viewport: Viewport = { themeColor: "#0A2E23", viewportFit: "cover", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
