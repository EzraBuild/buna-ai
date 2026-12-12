import { describe, expect, it } from "vitest";
import { encrypt, decrypt, normalizeCode, randomCode, stableHash, safeEqual } from "@/lib/crypto";

describe("crypto", () => {
  it("encrypts tokens at rest and detects tampering", () => {
    const enc = encrypt("EAAB-page-token");
    expect(enc).not.toContain("EAAB");
    expect(decrypt(enc)).toBe("EAAB-page-token");
    const parts = enc.split(".");
    parts[3] = parts[3].slice(0, -2) + (parts[3].endsWith("A") ? "BB" : "AA");
    expect(() => decrypt(parts.join("."))).toThrow();
  });

  it("generates readable codes and normalises what staff type", () => {
    for (let i = 0; i < 200; i++) {
      const c = randomCode();
      expect(c).toMatch(/^[A-HJ-NP-Z2-9]{3}-[2-9]{2}$/);
      expect(normalizeCode(c.toLowerCase().replace("-", " "))).toBe(c);
    }
    expect(normalizeCode("k7q42")).toBe("K7Q-42");
    expect(normalizeCode("hello there")).toBeNull();
  });

  it("hashes JSON independent of key order", () => {
    expect(stableHash({ a: 1, b: { c: 2, d: [1, 2] } })).toBe(stableHash({ b: { d: [1, 2], c: 2 }, a: 1 }));
    expect(stableHash({ a: 1 })).not.toBe(stableHash({ a: 2 }));
  });

  it("compares secrets safely", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual(null, "abc")).toBe(false);
    expect(safeEqual("", "")).toBe(false);
  });
});
