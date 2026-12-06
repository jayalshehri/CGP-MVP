import type { Metadata } from "next";
import { Geist, Geist_Mono, IBM_Plex_Sans_Arabic } from "next/font/google";
import "./globals.css";
import AppShell from "@/components/AppShell";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const arabic = IBM_Plex_Sans_Arabic({ weight: ["400", "500", "600", "700"], variable: "--font-cgp-arabic", subsets: ["arabic", "latin"], display: "swap" });

export const metadata: Metadata = {
  title: "CGP | Cyber Governance Platform",
  description: "Cyber Governance Platform for cybersecurity compliance, controls, evidence, and verification workflows.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="ar-SA-u-ca-gregory-nu-latn"
      dir="rtl"
      className={`${geistSans.variable} ${geistMono.variable} ${arabic.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col"><AppShell>{children}</AppShell></body>
    </html>
  );
}
