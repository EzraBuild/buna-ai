import { readFileSync } from "node:fs";
import path from "node:path";
import satori from "satori";
import { Resvg } from "@resvg/resvg-js";
import sharp from "sharp";

/**
 * The Designer's renderer: branded templates rendered with Satori (Noto Sans and Noto Sans
 * Ethiopic), so prices and Amharic text are exact. Image text comes from code (prices, offer
 * badge) and from the Copywriter (headline, subline), checked to fit before rendering.
 */

export type ImageSize = "feed" | "story";
export const SIZES: Record<ImageSize, { width: number; height: number }> = {
  feed: { width: 1080, height: 1350 },
  story: { width: 1080, height: 1920 },
};

export type ImageSpec = {
  template: "offer" | "item" | "event" | "holiday" | "brand";
  size: ImageSize;
  lang: "en" | "am";
  headline: string;
  subline?: string | null;
  itemName?: string | null;
  priceText?: string | null; // from code, e.g. "60 birr"
  badge?: string | null; // offer text from code, e.g. "2-for-1 Macchiato"
  footer?: string | null; // e.g. "Get your code in Telegram: @demo_bot"
  dateLine?: string | null; // e.g. "Fri, Jan 8 · Tir 30, 2019"
  cafe: string;
  brand: { primary: string; secondary: string; accent: string };
};

const ETHIOPIC = /[ሀ-፿]/;

/** Text limits per template line; Ethiopic glyphs are wider. */
export function fitErrors(spec: Pick<ImageSpec, "headline" | "subline" | "badge" | "size">): string[] {
  const errors: string[] = [];
  const limit = (text: string, latin: number, ethiopic: number) => (ETHIOPIC.test(text) ? ethiopic : latin);
  const h = limit(spec.headline, 34, 22);
  if (spec.headline.length > h) errors.push(`Headline is ${spec.headline.length} characters; this template fits ${h}.`);
  if (spec.subline) {
    const s = limit(spec.subline, 80, 52);
    if (spec.subline.length > s) errors.push(`Subline is ${spec.subline.length} characters; this template fits ${s}.`);
  }
  if (spec.badge && spec.badge.length > 70) errors.push("The offer badge is too long for the template.");
  return errors;
}

let fonts: { name: string; data: Buffer; weight: 400 | 700; style: "normal" }[] | null = null;
function loadFonts() {
  if (fonts) return fonts;
  const dir = path.join(process.cwd(), "assets", "fonts");
  const f = (file: string) => readFileSync(path.join(dir, file));
  fonts = [
    { name: "Noto Sans", data: f("noto-sans-latin-400-normal.woff"), weight: 400, style: "normal" },
    { name: "Noto Sans", data: f("noto-sans-latin-700-normal.woff"), weight: 700, style: "normal" },
    { name: "Noto Sans Ethiopic", data: f("noto-sans-ethiopic-ethiopic-400-normal.woff"), weight: 400, style: "normal" },
    { name: "Noto Sans Ethiopic", data: f("noto-sans-ethiopic-ethiopic-700-normal.woff"), weight: 700, style: "normal" },
  ];
  return fonts;
}

function Template({ spec }: { spec: ImageSpec }) {
  const { primary, secondary, accent } = spec.brand;
  const story = spec.size === "story";
  const { width, height } = SIZES[spec.size];
  const pad = 80;
  return (
    <div style={{ width, height, display: "flex", position: "relative", backgroundColor: secondary, fontFamily: "Noto Sans, Noto Sans Ethiopic", color: primary }}>
      <div style={{ position: "absolute", right: -140, top: story ? 260 : 150, width: 520, height: 520, borderRadius: 260, backgroundColor: accent, opacity: 0.25, display: "flex" }} />
      <div style={{ position: "absolute", left: -180, bottom: story ? 420 : 300, width: 420, height: 420, borderRadius: 210, backgroundColor: primary, opacity: 0.07, display: "flex" }} />
      <div style={{ position: "absolute", left: pad, top: pad, width: width - 2 * pad, height: height - 2 * pad, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%" }}>
          <div style={{ display: "flex", fontSize: 40, fontWeight: 700 }}>{spec.cafe}</div>
          {spec.dateLine && <div style={{ display: "flex", fontSize: 28, opacity: 0.8 }}>{spec.dateLine}</div>}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 28, width: "100%" }}>
          {spec.badge && (
            <div style={{ display: "flex", alignSelf: "flex-start", backgroundColor: primary, color: secondary, borderRadius: 999, padding: "16px 36px", fontSize: 44, fontWeight: 700 }}>
              {spec.badge}
            </div>
          )}
          <div style={{ display: "flex", flexWrap: "wrap", fontSize: spec.headline.length > 24 ? 84 : 100, fontWeight: 700, lineHeight: 1.1 }}>{spec.headline}</div>
          {spec.subline && <div style={{ display: "flex", flexWrap: "wrap", fontSize: 42, lineHeight: 1.35, opacity: 0.85 }}>{spec.subline}</div>}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 22, width: "100%", marginBottom: story ? 120 : 0 }}>
          {(spec.itemName || spec.priceText) && (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", backgroundColor: "#ffffff", borderRadius: 32, padding: "28px 40px" }}>
              <div style={{ display: "flex", fontSize: 48, fontWeight: 700, maxWidth: 560 }}>{spec.itemName ?? ""}</div>
              {spec.priceText && <div style={{ display: "flex", fontSize: 54, fontWeight: 700 }}>{spec.priceText}</div>}
            </div>
          )}
          {spec.footer && <div style={{ display: "flex", fontSize: 32, opacity: 0.85 }}>{spec.footer}</div>}
        </div>
      </div>
    </div>
  );
}

// 1x1 transparent PNG: the simulator skips real rendering (BUNA_SKIP_RENDER=1); rendering has its own tests.
const BLANK_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");

export async function renderPng(spec: ImageSpec): Promise<Buffer> {
  if (process.env.BUNA_SKIP_RENDER === "1") return BLANK_PNG;
  const { width, height } = SIZES[spec.size];
  const svg = await satori(<Template spec={spec} />, { width, height, fonts: loadFonts() });
  return new Resvg(svg, { fitTo: { mode: "width", value: width } }).render().asPng();
}

/** Instagram and TikTok accept JPEG (not PNG). */
export async function renderJpeg(spec: ImageSpec): Promise<Buffer> {
  return sharp(await renderPng(spec)).jpeg({ quality: 90, mozjpeg: true }).toBuffer();
}
