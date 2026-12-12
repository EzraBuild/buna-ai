/**
 * Money is integer santim everywhere (1 birr = 100 santim), in columns named *Cents. Floats only
 * appear at the edges (a price typed or read from a menu) and are converted once, here.
 */

export function birr(cents: number): string {
  const whole = Math.trunc(cents / 100);
  const frac = Math.abs(cents % 100);
  const wholeText = whole.toLocaleString("en-US");
  return frac === 0 ? `${wholeText} birr` : `${wholeText}.${String(frac).padStart(2, "0")} birr`;
}

/** "85" or "85.50", the number only, as printed on a menu or an image. */
export function priceNumber(cents: number): string {
  const whole = Math.trunc(cents / 100);
  const frac = Math.abs(cents % 100);
  return frac === 0 ? whole.toLocaleString("en-US") : `${whole.toLocaleString("en-US")}.${String(frac).padStart(2, "0")}`;
}

/** Birr (possibly with santim, e.g. 85.5) to integer santim. Rejects anything that isn't a finite, non-negative amount. */
export function toCents(birrAmount: number): number {
  if (!Number.isFinite(birrAmount) || birrAmount < 0) throw new RangeError(`Not a money amount: ${birrAmount}`);
  // Round on the decimal string, not the float product: 0.29 * 100 is 28.999999999999996.
  const cents = Math.round(Number(`${birrAmount}e2`));
  if (!Number.isSafeInteger(cents)) throw new RangeError(`Amount too large: ${birrAmount}`);
  return cents;
}

/** True for a value that can be stored as money: a whole, non-negative, safe integer of santim. */
export function isCents(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
