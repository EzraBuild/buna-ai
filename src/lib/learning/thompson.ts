import { db } from "@/lib/db";

/**
 * Thompson sampling (DESIGN.md "Learning what works"). For each option Buna keeps a Gamma
 * estimate of redemptions per post (shape = prior + redemptions, rate = prior + posts).
 * When the Manager plans, it draws from each estimate and prefers the best draw, so options
 * that work get used more, weak ones fade, and new ideas still get tried now and then.
 * Learning only changes choices inside the plan the owner approved; pinned items win.
 */

/** Small seeded PRNG (mulberry32) so tests and the simulator are reproducible. */
/** A 32-bit seed from a string (FNV-1a), for reproducible draws. */
export function seedFrom(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normal(rand: () => number): number {
  let u = 0;
  while (u === 0) u = rand();
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Gamma(shape, rate) sample, Marsaglia-Tsang. */
export function sampleGamma(shape: number, rate: number, rand: () => number = Math.random): number {
  if (shape < 1) return sampleGamma(shape + 1, rate, rand) * Math.pow(rand(), 1 / shape);
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x: number;
    let v: number;
    do {
      x = normal(rand);
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = rand();
    if (u < 1 - 0.0331 * x ** 4 || Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return (d * v) / rate;
  }
}

export type ArmEstimate = { option: string; shape: number; rate: number };

/** One Thompson draw per option, best first. */
export function rankByDraw(arms: ArmEstimate[], rand: () => number = Math.random): { option: string; draw: number; mean: number }[] {
  return arms
    .map((a) => ({ option: a.option, draw: sampleGamma(a.shape, a.rate, rand), mean: a.shape / a.rate }))
    .sort((x, y) => y.draw - x.draw);
}

export type Preferences = Record<"PLATFORM" | "TIME_SLOT" | "POST_TYPE" | "OFFER_TYPE", { option: string; draw: number; mean: number }[]>;

export async function drawPreferences(businessId: string, seed?: number): Promise<Preferences> {
  const arms = await db.arm.findMany({ where: { businessId } });
  const rand = seed === undefined ? Math.random : rng(seed);
  const by = (d: string) => rankByDraw(arms.filter((a) => a.dimension === d), rand);
  return { PLATFORM: by("PLATFORM"), TIME_SLOT: by("TIME_SLOT"), POST_TYPE: by("POST_TYPE"), OFFER_TYPE: by("OFFER_TYPE") };
}

/** Update an option after observing `posts` posts that brought `redemptions` redemptions. */
export async function observe(businessId: string, dimension: "PLATFORM" | "TIME_SLOT" | "POST_TYPE" | "OFFER_TYPE", option: string, posts: number, redemptions: number): Promise<void> {
  if (posts <= 0) return;
  await db.arm.upsert({
    where: { businessId_dimension_option: { businessId, dimension, option } },
    create: { businessId, dimension, option, shape: 2 + redemptions, rate: 1 + posts, pulls: posts, rewards: redemptions },
    update: { shape: { increment: redemptions }, rate: { increment: posts }, pulls: { increment: posts }, rewards: { increment: redemptions } },
  });
}

/** Is option A clearly worse than option B? (95% of posterior draws say so.) Used to keep the plan stable. */
export function clearlyWorse(a: ArmEstimate, b: ArmEstimate, draws = 2000, seed = 7): boolean {
  const rand = rng(seed);
  let worse = 0;
  for (let i = 0; i < draws; i++) if (sampleGamma(a.shape, a.rate, rand) < sampleGamma(b.shape, b.rate, rand)) worse++;
  return worse / draws >= 0.95;
}
