import { createCipheriv, createDecipheriv, randomBytes, randomInt, timingSafeEqual, createHash } from "node:crypto";
import { requireEnv } from "@/lib/env";

/**
 * AES-256-GCM for Meta and TikTok tokens at rest, with key versions for rotation.
 *   TOKEN_ENCRYPTION_KEY            the current key (32 bytes, base64)
 *   TOKEN_ENCRYPTION_KEY_VERSION    its version (default 1)
 *   TOKEN_ENCRYPTION_PREVIOUS_KEYS  older keys still readable: "1:<base64>,2:<base64>"
 * Ciphertext: k<version>.<iv>.<tag>.<ciphertext> (base64url). The legacy "v1." format is key version 1.
 * Rotation: set the new key and version, move the old key to PREVIOUS_KEYS, then run
 * `npm run tokens:rotate` to re-encrypt every stored token with the new key.
 */
function decodeKey(raw: string, name: string): Buffer {
  const buf = Buffer.from(raw, "base64");
  if (buf.length !== 32) throw new Error(`${name} must be 32 bytes, base64-encoded.`);
  return buf;
}

export function currentKeyVersion(): number {
  const v = Number(process.env.TOKEN_ENCRYPTION_KEY_VERSION ?? "1");
  if (!Number.isInteger(v) || v < 1) throw new Error("TOKEN_ENCRYPTION_KEY_VERSION must be a whole number from 1.");
  return v;
}

function keyFor(version: number): Buffer {
  if (version === currentKeyVersion()) return decodeKey(requireEnv("TOKEN_ENCRYPTION_KEY", "Token encryption"), "TOKEN_ENCRYPTION_KEY");
  for (const entry of (process.env.TOKEN_ENCRYPTION_PREVIOUS_KEYS ?? "").split(",").map((e) => e.trim()).filter(Boolean)) {
    const [v, raw] = entry.split(":");
    if (Number(v) === version && raw) return decodeKey(raw, `TOKEN_ENCRYPTION_PREVIOUS_KEYS (version ${v})`);
  }
  throw new Error(`No key for token key version ${version}. Add it to TOKEN_ENCRYPTION_PREVIOUS_KEYS.`);
}

export function encrypt(plain: string): string {
  const version = currentKeyVersion();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFor(version), iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [`k${version}`, iv.toString("base64url"), tag.toString("base64url"), ct.toString("base64url")].join(".");
}

/** The key version a stored token was encrypted with. */
export function keyVersionOf(token: string): number {
  const head = token.split(".")[0];
  if (head === "v1") return 1;
  const m = /^k(\d+)$/.exec(head ?? "");
  if (!m) throw new Error("Unrecognised encrypted token format.");
  return Number(m[1]);
}

export function decrypt(token: string): string {
  const [, iv, tag, ct] = token.split(".");
  if (!iv || !tag || !ct) throw new Error("Unrecognised encrypted token format.");
  const decipher = createDecipheriv("aes-256-gcm", keyFor(keyVersionOf(token)), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url")); // a tampered token fails here
  return Buffer.concat([decipher.update(Buffer.from(ct, "base64url")), decipher.final()]).toString("utf8");
}

/**
 * Constant-time comparison for secrets (webhook and tick). Both sides are hashed first, so the
 * comparison takes the same time whatever the lengths: neither the content nor the length leaks.
 */
export function safeEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const da = createHash("sha256").update(a, "utf8").digest();
  const dbuf = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(da, dbuf);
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
