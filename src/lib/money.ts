/** Money is integer birr cents everywhere. These helpers keep formatting exact. */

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

export function toCents(birrAmount: number): number {
  return Math.round(birrAmount * 100);
}
