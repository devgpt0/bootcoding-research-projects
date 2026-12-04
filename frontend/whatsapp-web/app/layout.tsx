import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Record | Candidate skill assessment",
  description: "Complete your candidate skill verification.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
