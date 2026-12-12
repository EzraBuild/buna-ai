/**
 * Is the target reachable from the baseline? Computed in code, so Buna's pushback is
 * explainable and testable. The rates are conservative defaults for a small Addis café;
 * the Analyst replaces them with the café's own numbers as data comes in.
 */

export type Audience = { TELEGRAM: number | null; FACEBOOK: number | null; INSTAGRAM: number | null; TIKTOK: number | null };

/** Expected share of followers who see an offer post, claim it, and redeem the code. */
export const DEFAULT_RATES: Record<keyof Audience, { reach: number; claim: number; redeem: number }> = {
  TELEGRAM: { reach: 0.35, claim: 0.04, redeem: 0.6 },
  FACEBOOK: { reach: 0.06, claim: 0.02, redeem: 0.5 },
  INSTAGRAM: { reach: 0.1, claim: 0.015, redeem: 0.45 },
  TIKTOK: { reach: 0.2, claim: 0.01, redeem: 0.5 },
};

export const OFFER_POSTS_PER_WEEK = 3;
/** Extra customers per window day can't sensibly exceed this share of current customers. */
export const CAPACITY_SHARE = 0.6;
/** A new café with no followers anywhere still has its bot and word of mouth. */
export const MIN_AUDIENCE = 300;

export type FeasibilityInput = {
  target: number;
  windowDays: number; // days in the goal period on which counted visits can happen
  weeks: number;
  audience: Audience;
  dailyCustomersEstimate: number | null; // customers in the window on a typical day today
  budgetCents: number;
  cheapestUnitCostCents: number; // cheapest valid offer's discount per redemption
};

export type Feasibility = {
  expected: number;
  low: number;
  high: number;
  feasible: boolean;
  limitedBy: "audience" | "capacity" | "budget";
  caps: { audience: number; capacity: number | null; budget: number };
  explanation: string;
};

export function assessFeasibility(i: FeasibilityInput): Feasibility {
  const known = Object.values(i.audience).filter((v): v is number => typeof v === "number" && v > 0);
  const audience = { ...i.audience };
  if (known.reduce((a, b) => a + b, 0) < MIN_AUDIENCE) audience.TELEGRAM = Math.max(audience.TELEGRAM ?? 0, MIN_AUDIENCE);

  let perWeek = 0;
  for (const p of Object.keys(DEFAULT_RATES) as (keyof Audience)[]) {
    const followers = audience[p] ?? 0;
    const r = DEFAULT_RATES[p];
    perWeek += followers * r.reach * r.claim * r.redeem * OFFER_POSTS_PER_WEEK;
  }
  const audienceCap = Math.round(perWeek * i.weeks);
  const capacityCap = i.dailyCustomersEstimate && i.dailyCustomersEstimate > 0 ? Math.round(i.dailyCustomersEstimate * CAPACITY_SHARE * i.windowDays) : null;
  const budgetCap = i.cheapestUnitCostCents > 0 ? Math.floor(i.budgetCents / i.cheapestUnitCostCents) : 0;

  const caps: [Feasibility["limitedBy"], number][] = [
    ["audience", audienceCap],
    ["budget", budgetCap],
  ];
  if (capacityCap !== null) caps.push(["capacity", capacityCap]);
  const [limitedBy, expected] = caps.reduce((min, c) => (c[1] < min[1] ? c : min));
  const low = Math.max(0, Math.round(expected * 0.8));
  const high = Math.max(low, Math.round(expected * 1.15));
  const hardCap = Math.min(budgetCap, capacityCap ?? Infinity);
  const highCapped = Math.min(high, hardCap);
  const feasible = i.target <= highCapped;

  const why =
    limitedBy === "budget"
      ? `the discount budget covers about ${budgetCap} redemptions of the cheapest offer that fits your cost floors`
      : limitedBy === "capacity"
        ? `about ${capacityCap} extra visits is the most I'd expect on top of ${i.dailyCustomersEstimate} customers a day in that window`
        : `your followers across platforms should bring about ${audienceCap} redeemed codes in ${i.weeks} weeks`;

  return {
    expected,
    low: Math.min(low, highCapped),
    high: highCapped,
    feasible,
    limitedBy,
    caps: { audience: audienceCap, capacity: capacityCap, budget: budgetCap },
    explanation: why,
  };
}

/** Number of days between start and deadline (inclusive) whose weekday is in `days`. */
export function countWindowDays(start: Date, deadline: Date, days: number[], weekdayOf: (d: Date) => number): number {
  let n = 0;
  for (let t = start.getTime(); t <= deadline.getTime(); t += 86_400_000) if (days.includes(weekdayOf(new Date(t)))) n++;
  return n;
}
