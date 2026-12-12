/**
 * Ethiopian calendar: date conversion and the holiday and fasting table, computed in code.
 * Fixed-date feasts come from Ethiopian dates; moveable ones from Orthodox Easter (Julian
 * computus); Islamic holidays depend on the moon, so they are entered per year and marked
 * approximate (the owner can correct any date).
 */

const ETH_EPOCH = 1723856; // JDN offset for the Ethiopian (Amete Mihret) calendar

export function gregorianToJdn(y: number, m: number, d: number): number {
  const a = Math.floor((14 - m) / 12);
  const yy = y + 4800 - a;
  const mm = m + 12 * a - 3;
  return d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045;
}

export function jdnToGregorian(jdn: number): { year: number; month: number; day: number } {
  const a = jdn + 32044;
  const b = Math.floor((4 * a + 3) / 146097);
  const c = a - Math.floor((146097 * b) / 4);
  const d = Math.floor((4 * c + 3) / 1461);
  const e = c - Math.floor((1461 * d) / 4);
  const m = Math.floor((5 * e + 2) / 153);
  return {
    day: e - Math.floor((153 * m + 2) / 5) + 1,
    month: m + 3 - 12 * Math.floor(m / 10),
    year: 100 * b + d - 4800 + Math.floor(m / 10),
  };
}

export function ethiopianToJdn(year: number, month: number, day: number): number {
  return ETH_EPOCH + 365 + 365 * (year - 1) + Math.floor(year / 4) + 30 * month + day - 31;
}

export function jdnToEthiopian(jdn: number): { year: number; month: number; day: number } {
  const r = (jdn - ETH_EPOCH) % 1461;
  const n = (r % 365) + 365 * Math.floor(r / 1460);
  return {
    year: 4 * Math.floor((jdn - ETH_EPOCH) / 1461) + Math.floor(r / 365) - Math.floor(r / 1460),
    month: Math.floor(n / 30) + 1,
    day: (n % 30) + 1,
  };
}

export function toEthiopian(y: number, m: number, d: number) {
  return jdnToEthiopian(gregorianToJdn(y, m, d));
}

export function toGregorian(y: number, m: number, d: number) {
  return jdnToGregorian(ethiopianToJdn(y, m, d));
}

export const ETH_MONTHS = ["Meskerem", "Tikimt", "Hidar", "Tahsas", "Tir", "Yekatit", "Megabit", "Miazia", "Ginbot", "Sene", "Hamle", "Nehase", "Pagume"];
export const ETH_MONTHS_AM = ["መስከረም", "ጥቅምት", "ኅዳር", "ታኅሣሥ", "ጥር", "የካቲት", "መጋቢት", "ሚያዝያ", "ግንቦት", "ሰኔ", "ሐምሌ", "ነሐሴ", "ጳጉሜ"];

/** "Tir 11, 2019" / "ጥር 11 2019" for a Gregorian date. */
export function ethiopianLabel(y: number, m: number, d: number, lang: "en" | "am" = "en"): string {
  const e = toEthiopian(y, m, d);
  return lang === "am" ? `${ETH_MONTHS_AM[e.month - 1]} ${e.day} ${e.year}` : `${ETH_MONTHS[e.month - 1]} ${e.day}, ${e.year}`;
}

function julianToJdn(y: number, m: number, d: number): number {
  const a = Math.floor((14 - m) / 12);
  const yy = y + 4800 - a;
  const mm = m + 12 * a - 3;
  return d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) - 32083;
}

/** Orthodox (Julian computus) Easter as a Gregorian date. */
export function orthodoxEasterGregorian(year: number): { year: number; month: number; day: number } {
  const a = year % 4;
  const b = year % 7;
  const c = year % 19;
  const d = (19 * c + 15) % 30;
  const e = (2 * a + 4 * b - d + 34) % 7;
  const month = Math.floor((d + e + 114) / 31);
  const day = ((d + e + 114) % 31) + 1;
  return jdnToGregorian(julianToJdn(year, month, day));
}

export type CalendarEntry = { date: string; kind: "FASTING" | "HOLIDAY" | "RAMADAN"; name: string; nameAm: string; notes?: string };

const pad = (n: number) => String(n).padStart(2, "0");
const key = (g: { year: number; month: number; day: number }) => `${g.year}-${pad(g.month)}-${pad(g.day)}`;
const fromJdn = (jdn: number) => key(jdnToGregorian(jdn));

/** Islamic holidays, entered per year from published calendars (moon-dependent: approximate). */
export const LUNAR_DATES: Record<number, { ramadanStart: string; ramadanEnd: string; eidFitr: string; eidAdha: string; mawlid: string }> = {
  2026: { ramadanStart: "2026-02-18", ramadanEnd: "2026-03-19", eidFitr: "2026-03-20", eidAdha: "2026-05-27", mawlid: "2026-08-26" },
  2027: { ramadanStart: "2027-02-08", ramadanEnd: "2027-03-09", eidFitr: "2027-03-10", eidAdha: "2027-05-17", mawlid: "2027-08-15" },
  2028: { ramadanStart: "2028-01-28", ramadanEnd: "2028-02-25", eidFitr: "2028-02-26", eidAdha: "2028-05-05", mawlid: "2028-08-03" },
};

/** All holiday and fasting entries for a Gregorian year. */
export function calendarForYear(year: number): CalendarEntry[] {
  const out: CalendarEntry[] = [];
  const add = (jdn: number, kind: CalendarEntry["kind"], name: string, nameAm: string, notes?: string) => out.push({ date: fromJdn(jdn), kind, name, nameAm, notes });

  const easter = orthodoxEasterGregorian(year);
  const easterJdn = gregorianToJdn(easter.year, easter.month, easter.day);

  // Holidays with fixed Gregorian dates (in 1900-2099).
  add(gregorianToJdn(year, 1, 7), "HOLIDAY", "Genna (Ethiopian Christmas)", "ገና");
  add(gregorianToJdn(year, 3, 2), "HOLIDAY", "Adwa Victory Day", "የዓድዋ ድል በዓል");
  add(gregorianToJdn(year, 5, 1), "HOLIDAY", "International Labour Day", "የሠራተኞች ቀን");
  add(gregorianToJdn(year, 5, 5), "HOLIDAY", "Patriots' Victory Day", "የአርበኞች ቀን");
  add(gregorianToJdn(year, 5, 28), "HOLIDAY", "Downfall of the Derg", "ግንቦት 20");

  // Holidays fixed in the Ethiopian calendar. The Ethiopian year starting in this Gregorian September:
  const ethYearSep = toEthiopian(year, 9, 20).year; // Meskerem of that year falls in Sep
  add(ethiopianToJdn(ethYearSep, 1, 1), "HOLIDAY", "Enkutatash (Ethiopian New Year)", "እንቁጣጣሽ");
  add(ethiopianToJdn(ethYearSep, 1, 17), "HOLIDAY", "Meskel", "መስቀል");
  const ethYearJan = toEthiopian(year, 1, 20).year; // the Ethiopian year containing this January
  add(ethiopianToJdn(ethYearJan, 5, 11), "HOLIDAY", "Timket (Epiphany)", "ጥምቀት");
  add(ethiopianToJdn(ethYearJan, 5, 10), "FASTING", "Gehad (eve of Timket)", "ገሀድ");

  // Moveable feasts and fasts from Easter.
  add(easterJdn, "HOLIDAY", "Fasika (Easter)", "ፋሲካ");
  add(easterJdn - 2, "HOLIDAY", "Siklet (Good Friday)", "ስቅለት");
  for (let i = 0; i < 3; i++) add(easterJdn - 69 + i, "FASTING", "Tsome Nenewe (Fast of Nineveh)", "ጾመ ነነዌ");
  for (let i = 55; i >= 1; i--) add(easterJdn - i, "FASTING", "Abiy Tsom (Great Lent)", "ዐቢይ ጾም");
  const apostlesEnd = ethiopianToJdn(toEthiopian(year, 7, 1).year, 11, 4); // Hamle 4
  for (let j = easterJdn + 51; j <= apostlesEnd; j++) add(j, "FASTING", "Tsome Hawaryat (Apostles' Fast)", "ጾመ ሐዋርያት");
  const nehaseYear = toEthiopian(year, 8, 10).year;
  for (let dd = 1; dd <= 15; dd++) add(ethiopianToJdn(nehaseYear, 12, dd), "FASTING", "Tsome Filseta (Fast of the Assumption)", "ጾመ ፍልሰታ");
  // Advent: Hidar 15 to Tahsas 28. Both the one ending this January and the one starting this November.
  for (const ey of [ethYearJan, ethYearSep]) {
    for (let j = ethiopianToJdn(ey, 3, 15); j <= ethiopianToJdn(ey, 4, 28); j++) {
      const g = jdnToGregorian(j);
      if (g.year === year) add(j, "FASTING", "Tsome Nebiyat (Advent)", "ጾመ ነቢያት");
    }
  }

  // Wednesday and Friday fasts, except the 50 days after Easter and on Genna and Timket.
  const genna = gregorianToJdn(year, 1, 7);
  const timket = ethiopianToJdn(ethYearJan, 5, 11);
  for (let j = gregorianToJdn(year, 1, 1); j <= gregorianToJdn(year, 12, 31); j++) {
    const weekday = (j + 1) % 7; // 0 Sunday
    if (weekday !== 3 && weekday !== 5) continue;
    if (j >= easterJdn && j <= easterJdn + 49) continue;
    if (j === genna || j === timket) continue;
    add(j, "FASTING", weekday === 3 ? "Wednesday fast" : "Friday fast", weekday === 3 ? "የረቡዕ ጾም" : "የዓርብ ጾም");
  }

  const lunar = LUNAR_DATES[year];
  if (lunar) {
    const note = "Moon-dependent; approximate until announced";
    const d = (s: string) => {
      const [yy, mm, dd] = s.split("-").map(Number);
      return gregorianToJdn(yy, mm, dd);
    };
    add(d(lunar.eidFitr), "HOLIDAY", "Eid al-Fitr", "ዒድ አል ፈጥር", note);
    add(d(lunar.eidAdha), "HOLIDAY", "Eid al-Adha (Arafa)", "ዒድ አል አድሐ", note);
    add(d(lunar.mawlid), "HOLIDAY", "Mawlid", "መውሊድ", note);
    for (let j = d(lunar.ramadanStart); j <= d(lunar.ramadanEnd); j++) add(j, "RAMADAN", "Ramadan", "ረመዳን", note);
  }

  // Keep the year only, and one entry per (date, kind, name).
  const seen = new Set<string>();
  return out
    .filter((e) => e.date.startsWith(`${year}-`))
    .filter((e) => {
      const k = `${e.date}|${e.kind}|${e.name}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** Fasting and holiday status of a day, from a list of entries (e.g. loaded from the table). */
export function dayStatus(entries: { date: string; kind: string; name: string }[], dayKey: string) {
  const today = entries.filter((e) => e.date === dayKey);
  return {
    fasting: today.some((e) => e.kind === "FASTING"),
    holidays: today.filter((e) => e.kind === "HOLIDAY").map((e) => e.name),
    ramadan: today.some((e) => e.kind === "RAMADAN"),
  };
}
