/**
 * Where to go after signing in: a path on this site, or the fallback. Never another site, whatever the
 * query says (`//evil.example`, `/\evil.example`, `https://…` and control characters all fall back).
 */
export function safeRedirectPath(value: string | null | undefined, fallback = "/app"): string {
  const v = value?.trim();
  if (!v || !v.startsWith("/") || v.startsWith("//") || v.includes("\\") || /[\u0000-\u001f\u007f]/.test(v)) return fallback;
  try {
    const base = new URL("https://buna.invalid");
    const url = new URL(v, base);
    if (url.origin !== base.origin || url.username || url.password) return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}

/** The header the proxy sets with the page that was asked for, so sign-in can come back to it. */
export const REQUESTED_PATH_HEADER = "x-buna-path";
