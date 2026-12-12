import { createCipheriv, createDecipheriv, randomBytes, randomInt, timingSafeEqual, createHash } from "node:crypto";
import { requireEnv } from "@/lib/env";

/** AES-256-GCM for Meta and TikTok tokens at rest. Format: v1.<iv>.<tag>.<ciphertext> (base64url). */
function key(): Buffer {
  const raw = Buffer.from(requireEnv("TOKEN_ENCRYPTION_KEY", "Token encryption"), "base64");
  if (raw.length !== 32) throw new Error("TOKEN_ENCRYPTION_KEY must be 32 bytes, base64-encoded.");
  return raw;
}

export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", iv.toString("base64url"), tag.toString("base64url"), ct.toString("base64url")].join(".");
}

export function decrypt(token: string): string {
  const [v, iv, tag, ct] = token.split(".");
  if (v !== "v1" || !iv || !tag || !ct) throw new Error("Unrecognised encrypted token format.");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ct, "base64url")), decipher.final()]).toString("utf8");
}

/** Constant-time comparison for secrets (webhook and tick). */
export function safeEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

// Unambiguous characters for codes customers read aloud (no 0/O, 1/I/L).
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ";
const CODE_DIGITS = "23456789";

/** "K7Q-42": 3 letters/digits + 2 digits, about 1.2M combinations per business, checked for uniqueness in the DB. */
export function randomCode(): string {
  const pool = CODE_ALPHABET + CODE_DIGITS;
  let head = "";
  for (let i = 0; i < 3; i++) head += pool[randomInt(pool.length)];
  let tail = "";
  for (let i = 0; i < 2; i++) tail += CODE_DIGITS[randomInt(CODE_DIGITS.length)];
  return `${head}-${tail}`;
}

/** Normalise what staff type: "k7q 42", "K7Q42", "k7q-42" all become "K7Q-42". */
export function normalizeCode(input: string): string | null {
  const cleaned = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (cleaned.length !== 5) return null;
  return `${cleaned.slice(0, 3)}-${cleaned.slice(3)}`;
}

export function randomToken(bytes = 12): string {
  return randomBytes(bytes).toString("base64url");
}

/** Short lowercase id for deep links and campaign short codes. */
export function shortId(length = 6): string {
  const alphabet = "abcdefghijkmnpqrstuvwxyz23456789";
  let out = "";
  for (let i = 0; i < length; i++) out += alphabet[randomInt(alphabet.length)];
  return out;
}

export function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/** Stable hash of a JSON value (keys sorted), used to match an approval to the exact action. */
export function stableHash(value: unknown): string {
  return sha256(stableStringify(value));
}

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
}
