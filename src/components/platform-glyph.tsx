/**
 * Simple monochrome platform marks, drawn for Buna (not the platforms' official logos).
 * They take currentColor, so they follow the theme.
 */
export type PlatformKey = "FACEBOOK" | "INSTAGRAM" | "TIKTOK" | "TELEGRAM";

export const PLATFORM_LABEL: Record<PlatformKey, string> = { FACEBOOK: "Facebook", INSTAGRAM: "Instagram", TIKTOK: "TikTok", TELEGRAM: "Telegram" };

export function PlatformGlyph({ platform, className = "size-4", title }: { platform: PlatformKey | string; className?: string; title?: string }) {
  const label = title ?? PLATFORM_LABEL[platform as PlatformKey] ?? platform;
  const common = { viewBox: "0 0 24 24", className, fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, role: "img", "aria-label": label };
  switch (platform) {
    case "FACEBOOK":
      return (
        <svg {...common}>
          <rect x="3" y="3" width="18" height="18" rx="1" />
          <path d="M15.5 8h-1.8c-1 0-1.7.7-1.7 1.7V21M9.5 13h5.5" />
        </svg>
      );
    case "INSTAGRAM":
      return (
        <svg {...common}>
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="17.3" cy="6.7" r="0.6" fill="currentColor" stroke="none" />
        </svg>
      );
    case "TIKTOK":
      return (
        <svg {...common}>
          <path d="M14 3v11.5a3.5 3.5 0 1 1-3.5-3.5" />
          <path d="M14 3c.4 2.6 2.2 4.3 5 4.5" />
        </svg>
      );
    case "TELEGRAM":
      return (
        <svg {...common}>
          <path d="M21 4 3 11l6 2.2L19 7l-7.6 8.2L18 20l3-16Z" />
          <path d="M9 13.2V19l2.8-2.9" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8" />
        </svg>
      );
  }
}
