import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Geist, Geist_Mono, Noto_Sans_Ethiopic } from "next/font/google";
import { env } from "@/lib/env";
import { Providers } from "./providers";
import "./globals.css";
import "./themes.css";

const geist = Geist({ variable: "--font-geist", subsets: ["latin"], display: "swap" });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"], display: "swap" });
const ethiopic = Noto_Sans_Ethiopic({ variable: "--font-ethiopic", subsets: ["ethiopic"], weight: ["400", "500", "600"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "Buna · an AI marketing employee for Addis cafés", template: "%s · Buna" },
  description: "Give Buna a goal, get customers through the door. It plans, posts on Facebook, Instagram, TikTok and Telegram, answers customers, and counts every customer at your counter.",
};

export const viewport: Viewport = {
  themeColor: "#0c0c0d",
  width: "device-width",
  initialScale: 1,
};

/** Applies the saved theme before first paint, so there is no flash. Dark is the default. */
// Before first paint: light or dark, and the colour preset if one was picked (Setup → Appearance).
const themeScript = `try{var d=document.documentElement,t=localStorage.getItem("buna-mode"),p=localStorage.getItem("buna-preset");d.classList.add(t==="light"?"light":"dark");if(p)d.dataset.preset=p}catch(e){document.documentElement.classList.add("dark")}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  const e = env();
  const google = Boolean(e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET);
  const passwordLogin = process.env.ENABLE_PASSWORD_LOGIN === "1" && process.env.NODE_ENV !== "production";
  return (
    <html lang="en" className={`${geist.variable} ${geistMono.variable} ${ethiopic.variable} h-full`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-full font-sans">
        <Providers google={google} passwordLogin={passwordLogin}>
          {children}
        </Providers>
      </body>
    </html>
  );
}
