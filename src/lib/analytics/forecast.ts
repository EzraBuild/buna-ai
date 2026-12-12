/**
 * Progress forecast (DESIGN.md "Progress against the goal"): daily redemptions are a Poisson
 * rate with a Gamma prior, so the forecast is a probability of reaching the target, not a
 * single number. Future redemptions over the remaining window days follow a negative binomial.
 */

export type ForecastInput = {
  target: number;
  progress: number; // redemptions counted so far
  elapsedDays: number; // window days so far
  remainingDays: number; // window days left until the deadline
  priorRate: number; // expected redemptions per window day, from the plan
  priorWeightDays?: number; // how many days of evidence the prior is worth
};

export type ForecastStatus = "on_track" | "at_risk" | "off_track";

export type Forecast = {
  progress: number;
  target: number;
  probability: number;
  status: ForecastStatus;
  expectedAtDeadline: number;
  rate: { shape: number; rate: number; mean: number };
};

export const ON_TRACK = 0.7;
export const OFF_TRACK = 0.2;

export function statusFor(p: number): ForecastStatus {
  return p >= ON_TRACK ? "on_track" : p >= OFF_TRACK ? "at_risk" : "off_track";
}

/** P(X >= k) for X ~ NegBin(r, p) (number of failures), computed by summing the pmf. */
export function negBinTail(k: number, r: number, p: number): number {
  if (k <= 0) return 1;
  let pmf = Math.exp(r * Math.log(p)); // P(X = 0)
  let cdf = pmf;
  for (let i = 1; i < k; i++) {
    pmf *= ((i - 1 + r) / i) * (1 - p);
    cdf += pmf;
    if (cdf >= 1 - 1e-12) return 0;
  }
  return Math.max(0, Math.min(1, 1 - cdf));
}

export function forecast(i: ForecastInput): Forecast {
  const w = i.priorWeightDays ?? 3;
  const shape = Math.max(0.5, i.priorRate * w) + i.progress;
  const rate = w + Math.max(0, i.elapsedDays);
  const needed = i.target - i.progress;
  let probability: number;
  if (needed <= 0) probability = 1;
  else if (i.remainingDays <= 0) probability = 0;
  else probability = negBinTail(needed, shape, rate / (rate + i.remainingDays));
  return {
    progress: i.progress,
    target: i.target,
    probability,
    status: statusFor(probability),
    expectedAtDeadline: Math.round(i.progress + (i.remainingDays * shape) / rate),
    rate: { shape, rate, mean: shape / rate },
  };
}
