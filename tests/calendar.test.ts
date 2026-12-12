import { describe, expect, it } from "vitest";
import { toEthiopian, toGregorian, orthodoxEasterGregorian, calendarForYear } from "@/lib/calendar/ethiopian";

describe("Ethiopian calendar", () => {
  it("converts known dates", () => {
    expect(toEthiopian(2025, 9, 11)).toEqual({ year: 2018, month: 1, day: 1 }); // Enkutatash 2018
    expect(toGregorian(2018, 1, 1)).toEqual({ year: 2025, month: 9, day: 11 });
    expect(toEthiopian(2026, 1, 7)).toEqual({ year: 2018, month: 4, day: 29 }); // Genna
    expect(toGregorian(2020, 1, 1)).toEqual({ year: 2027, month: 9, day: 12 }); // New Year before a Gregorian leap year
  });

  it("round-trips every day of 2027", () => {
    for (let m = 1; m <= 12; m++) {
      for (let d = 1; d <= 28; d++) {
        const e = toEthiopian(2027, m, d);
        expect(toGregorian(e.year, e.month, e.day)).toEqual({ year: 2027, month: m, day: d });
      }
    }
  });

  it("computes Orthodox Easter (Fasika)", () => {
    expect(orthodoxEasterGregorian(2026)).toEqual({ year: 2026, month: 4, day: 12 });
    expect(orthodoxEasterGregorian(2027)).toEqual({ year: 2027, month: 5, day: 2 });
    expect(orthodoxEasterGregorian(2028)).toEqual({ year: 2028, month: 4, day: 16 });
  });

  it("lists holidays and fasting days for 2027", () => {
    const cal = calendarForYear(2027);
    const on = (date: string) => cal.filter((e) => e.date === date).map((e) => e.name);
    expect(on("2027-01-07")).toContain("Genna (Ethiopian Christmas)");
    expect(on("2027-01-19")).toContain("Timket (Epiphany)");
    expect(on("2027-05-02")).toContain("Fasika (Easter)");
    expect(on("2027-04-30")).toContain("Siklet (Good Friday)");
    expect(on("2027-09-12")).toContain("Enkutatash (Ethiopian New Year)");
    expect(on("2027-09-28")).toContain("Meskel");
    expect(on("2027-03-10")).toContain("Eid al-Fitr");
    // Great Lent covers the 55 days before Easter.
    expect(on("2027-03-08")).toContain("Abiy Tsom (Great Lent)");
    // No Wednesday/Friday fast in the 50 days after Easter (Wed May 5, 2027).
    expect(on("2027-05-05").some((n) => n.includes("Wednesday"))).toBe(false);
    // A normal Wednesday is a fasting day (Wed Oct 6, 2027).
    expect(on("2027-10-06")).toContain("Wednesday fast");
    // Advent starts Hidar 15 (Nov 25, 2027, the year after an Ethiopian leap year).
    expect(cal.some((e) => e.name === "Tsome Nebiyat (Advent)" && e.date === "2027-12-01")).toBe(true);
  });
});
