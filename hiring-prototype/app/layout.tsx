import type { Metadata, Viewport } from "next";
import { DM_Sans } from "next/font/google";
import { COMPANY } from "@/lib/config";
import "./globals.css";

// Latin only. Other scripts use the phone's own fonts, so there is nothing more to download.
const font = DM_Sans({ subsets: ["latin"], display: "swap", variable: "--font" });

export const metadata: Metadata = {
  title: `Picker & Packer · ${COMPANY}`,
  description: "A short, simple skill assessment in your language.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#000000",
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={font.variable} suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
