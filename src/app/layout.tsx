import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Figtree, Fraunces, Noto_Sans_Ethiopic } from "next/font/google";
import { env } from "@/lib/env";
import { Providers } from "./providers";
import "./globals.css";

const figtree = Figtree({ variable: "--font-figtree", subsets: ["latin"], display: "swap" });
const fraunces = Fraunces({ variable: "--font-fraunces", subsets: ["latin"], axes: ["SOFT", "opsz"], display: "swap" });
const ethiopic = Noto_Sans_Ethiopic({ variable: "--font-ethiopic", subsets: ["ethiopic"], weight: ["400", "500", "600", "700"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "Buna · an AI marketing employee for Addis cafés", template: "%s · Buna" },
  description: "Hire Buna with a goal. It plans, posts across Facebook, Instagram, TikTok and Telegram, answers customers, and counts every customer it brings in.",
};

export const viewport: Viewport = { themeColor: "#4a2c1d", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  const e = env();
  const google = Boolean(e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET);
  const passwordLogin = process.env.ENABLE_PASSWORD_LOGIN === "1" && process.env.NODE_ENV !== "production";
  return (
    <html lang="en" className={`${figtree.variable} ${fraunces.variable} ${ethiopic.variable} h-full`}>
      <body className="min-h-full font-sans">
        <Providers google={google} passwordLogin={passwordLogin}>
          {children}
        </Providers>
      </body>
    </html>
  );
}
