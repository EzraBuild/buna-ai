/**
 * Time in Addis Ababa (UTC+3, no daylight saving) and the per-business demo clock.
 * All business logic reads "now" through businessNow() so the simulator and the
 * demo can move time forward without touching the system clock.
 */

export const ADDIS_OFFSET_MINUTES = 180;
const MS_MIN = 60_000;
export const MS_HOUR = 3_600_000;
export const MS_DAY = 86_400_000;

export type ClockSource = { clockOffsetMinutes: number };

export function businessNow(business: ClockSource, realNow: Date = new Date()): Date {
  return new Date(realNow.getTime() + business.clockOffsetMinutes * MS_MIN);
}

/** How long ago in real time: "just now", "4m ago", "3h ago", "2d ago". */
export function ago(from: Date, now = Date.now()): string {
  const m = Math.round((now - from.getTime()) / MS_MIN);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
}

export type AddisParts = {
  year: number;
  month: number; // 1-12
  day: number;
  weekday: number; // 0 Sunday .. 6 Saturday
  hour: number;
  minute: number;
};

export function addisParts(date: Date): AddisParts {
  const shifted = new Date(date.getTime() + ADDIS_OFFSET_MINUTES * MS_MIN);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    weekday: shifted.getUTCDay(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  };
}

/** A Date for a wall-clock time in Addis Ababa. */
export function addisDate(year: number, month: number, day: number, hour = 0, minute = 0): Date {
  return new Date(Date.UTC(year, month - 1, day, hour, minute) - ADDIS_OFFSET_MINUTES * MS_MIN);
}

/** Midnight (Addis) at the start of the given instant's Addis day. */
export function addisStartOfDay(date: Date): Date {
  const p = addisParts(date);
  return addisDate(p.year, p.month, p.day);
}

/** "2027-01-08" for the Addis calendar day of an instant. */
export function addisDayKey(date: Date): string {
  const p = addisParts(date);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** Parse "2027-01-08" as an Addis calendar day (midnight Addis). */
export function dayKeyToDate(key: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) throw new Error(`Bad day key: ${key}`);
  return addisDate(Number(m[1]), Number(m[2]), Number(m[3]));
}

/** A @db.Date column value (UTC midnight) for an Addis day. */
export function dbDate(key: string): Date {
  return new Date(`${key}T00:00:00.000Z`);
}

export function dbDateToKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * MS_DAY);
}

export function daysBetween(a: Date, b: Date): number {
  return (b.getTime() - a.getTime()) / MS_DAY;
}

const WEEKDAYS_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const WEEKDAYS_AM = ["እሑድ", "ሰኞ", "ማክሰኞ", "ረቡዕ", "ሐሙስ", "ዓርብ", "ቅዳሜ"];
const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function weekdayName(date: Date, lang: "en" | "am" = "en"): string {
  const w = addisParts(date).weekday;
  return lang === "am" ? WEEKDAYS_AM[w] : WEEKDAYS_EN[w];
}

/** "Jan 31" */
export function shortDate(date: Date): string {
  const p = addisParts(date);
  return `${MONTHS_EN[p.month - 1]} ${p.day}`;
}

/** "3 pm", "10 am", "3:30 pm" */
export function clockLabel(hour: number, minute = 0): string {
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  const suffix = hour < 12 ? "am" : "pm";
  return minute ? `${h12}:${String(minute).padStart(2, "0")} ${suffix}` : `${h12} ${suffix}`;
}

/** "3–5 pm" or "11 am–1 pm" */
export function hourRangeLabel(startHour: number, endHour: number): string {
  const sameHalf = (startHour < 12) === (endHour < 12);
  if (sameHalf) {
    const s = startHour % 12 === 0 ? 12 : startHour % 12;
    return `${s}–${clockLabel(endHour)}`;
  }
  return `${clockLabel(startHour)}–${clockLabel(endHour)}`;
}

/** "Friday 10 am" */
export function dayTimeLabel(date: Date): string {
  const p = addisParts(date);
  return `${weekdayName(date)} ${clockLabel(p.hour, p.minute)}`;
}

export const TIME_SLOT_HOURS: Record<"MORNING" | "MIDDAY" | "AFTERNOON" | "EVENING", number> = {
  MORNING: 8,
  MIDDAY: 12,
  AFTERNOON: 15,
  EVENING: 18,
};

export function slotForHour(hour: number): "MORNING" | "MIDDAY" | "AFTERNOON" | "EVENING" {
  if (hour < 11) return "MORNING";
  if (hour < 14) return "MIDDAY";
  if (hour < 17) return "AFTERNOON";
  return "EVENING";
}
