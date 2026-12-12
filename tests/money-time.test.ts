import { describe, expect, it } from "vitest";
import { birr, isCents, priceNumber, toCents } from "@/lib/money";
import { addisDayKey, addisParts, addisStartOfDay, clockLabel } from "@/lib/time";
import { toEthiopian, toGregorian } from "@/lib/calendar/ethiopian";

describe("Money is integer santim", () => {
  it("converts birr to santim exactly, without float drift", () => {
    expect(toCents(0.29)).toBe(29); // 0.29 * 100 is 28.999999999999996 in floating point
    expect(toCents(85.5)).toBe(8550);
    expect(toCents(1.005)).toBe(101);
    expect(toCents(60)).toBe(6000);
    expect(toCents(0)).toBe(0);
  });
  it("refuses amounts that aren't money", () => {
    for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => toCents(bad)).toThrow(RangeError);
    expect(isCents(6000)).toBe(true);
    expect(isCents(60.5)).toBe(false);
    expect(isCents(-1)).toBe(false);
  });
  it("formats santim exactly", () => {
    expect(birr(8550)).toBe("85.50 birr");
    expect(birr(400000)).toBe("4,000 birr");
    expect(priceNumber(6005)).toBe("60.05");
  });
});

describe("Times are stored in UTC and shown in Addis Ababa (UTC+3)", () => {
  it("shows a UTC instant in Addis time", () => {
    const p = addisParts(new Date("2027-01-05T12:00:00.000Z"));
    expect([p.year, p.month, p.day, p.hour]).toEqual([2027, 1, 5, 15]);
    expect(clockLabel(p.hour, p.minute)).toBe("3 pm");
  });
  it("puts a late-evening UTC instant on the next Addis day", () => {
    expect(addisDayKey(new Date("2027-01-05T21:30:00.000Z"))).toBe("2027-01-06");
    expect(addisStartOfDay(new Date("2027-01-05T21:30:00.000Z")).toISOString()).toBe("2027-01-05T21:00:00.000Z");
  });
});

describe("Ethiopian calendar against known dates", () => {
  const cases: [string, [number, number, number], [number, number, number]][] = [
    ["Enkutatash 2017", [2024, 9, 11], [2017, 1, 1]],
    ["Enkutatash 2016, a year before a Gregorian leap year", [2023, 9, 12], [2016, 1, 1]],
    ["Pagume 6 of the leap year 2015", [2023, 9, 11], [2015, 13, 6]],
    ["Meskel 2017", [2024, 9, 27], [2017, 1, 17]],
    ["Genna 2019", [2027, 1, 7], [2019, 4, 29]],
    ["Timket 2019", [2027, 1, 19], [2019, 5, 11]],
    ["Adwa Victory Day 2019", [2027, 3, 2], [2019, 6, 23]],
  ];
  for (const [name, g, e] of cases) {
    it(name, () => {
      expect(toEthiopian(...g)).toEqual({ year: e[0], month: e[1], day: e[2] });
      expect(toGregorian(...e)).toEqual({ year: g[0], month: g[1], day: g[2] });
    });
  }
});
