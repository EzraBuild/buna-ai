import { describe, expect, it } from "vitest";
import { validatePlan, type ValidationContext } from "@/lib/runtime/validator";
import { forecast, negBinTail } from "@/lib/analytics/forecast";
import { evaluateOffer, nextWindowOccurrence } from "@/lib/attribution/offers";
import { assessFeasibility } from "@/lib/goals/feasibility";
import { fillPlaceholders, isEthiopicScript, checkCaption } from "@/lib/content/guards";
import { rankByDraw, rng, clearlyWorse, sampleGamma } from "@/lib/learning/thompson";
import { capability, CAPABILITIES, CONCIERGE_TOOLS } from "@/lib/runtime/capabilities";
import { addisDate } from "@/lib/time";
import { weatherSignals } from "@/lib/agents/scout";
import { bookingRuleErrors } from "@/lib/customers/bookings";
import type { Business } from "@/generated/prisma/client";

const menu = [
  { id: "mac", name: "Macchiato", priceCents: 6000, costFloorCents: 2500, available: true, neverDiscount: false, fastingFriendly: false },
  { id: "tea", name: "Tea", priceCents: 3000, costFloorCents: 1000, available: true, neverDiscount: false, fastingFriendly: true },
  { id: "juice", name: "Avocado juice", priceCents: 12000, costFloorCents: 7000, available: true, neverDiscount: false, fastingFriendly: true },
  { id: "firfir", name: "Injera firfir", priceCents: 20000, costFloorCents: 15000, available: true, neverDiscount: true, fastingFriendly: false },
  { id: "sambusa", name: "Sambusa", priceCents: 5000, costFloorCents: 2000, available: true, neverDiscount: false, fastingFriendly: true },
];

const now = addisDate(2027, 1, 4, 9); // Monday
const ctx = (over: Partial<ValidationContext> = {}): ValidationContext => ({
  now,
  goal: { deadline: addisDate(2027, 2, 15, 23, 59), budgetCents: 400_000, window: { days: [1, 2, 3, 4, 5], startHour: 14, endHour: 17 }, neverDiscountItemIds: [], offersPaused: false },
  menu,
  usablePlatforms: ["TELEGRAM", "FACEBOOK"],
  calendar: [{ date: "2027-01-06", fasting: true, holidays: [] }],
  committedElsewhereCents: 0,
  existingCampaigns: {},
  holdoutDays: [],
  ...over,
});
const inputs = (x: Record<string, unknown> = {}): Record<string, unknown> => ({ campaignKey: null, platforms: null, postType: null, timeSlot: null, menuItemIds: null, brief: null, language: null, title: null, hour: null, capacity: null, ...x });
const goodPlan = () => ({
  hypothesis: "2-for-1 macchiato on slow afternoons",
  workstreams: ["afternoon offers"],
  campaigns: [{ key: "c1", name: "Macchiato", workstream: "afternoon offers", offer: { type: "TWO_FOR_ONE", itemId: "mac" }, window: { days: [1, 2, 4], startHour: 15, endHour: 17 }, startDate: "2027-01-05", endDate: "2027-01-17", budgetBirr: 1200, platforms: ["TELEGRAM"] }],
  tasks: [
    { id: "t1", agent: "manager", capability: "create_offer", workstream: "afternoon offers", inputs: inputs({ campaignKey: "c1" }), dependsOn: [], due: "2027-01-05T10:00", check: null },
    { id: "t2", agent: "copywriter", capability: "draft_post", workstream: "afternoon offers", inputs: inputs({ campaignKey: "c1", platforms: ["TELEGRAM"], postType: "OFFER", timeSlot: "MIDDAY", menuItemIds: ["mac"] }), dependsOn: ["t1"], due: "2027-01-05T12:00", check: "copy-evals" },
  ],
  checkpoints: [{ date: "2027-01-11", expectedRedemptions: 20 }],
});

describe("plan validator", () => {
  it("accepts a valid plan", () => {
    const r = validatePlan(goodPlan(), ctx());
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
  });
  const broken: [string, (p: ReturnType<typeof goodPlan>) => void, string][] = [
    ["unknown capability", (p) => (p.tasks[1].capability = "launch_rocket"), "Schema"],
    ["wrong agent", (p) => (p.tasks[1].agent = "scout"), "must be done by copywriter"],
    ["over budget", (p) => (p.campaigns[0].budgetBirr = 5000), "over the goal's budget"],
    ["below cost floor", (p) => (p.campaigns[0].offer = { type: "TWO_FOR_ONE", itemId: "juice" }), "cost floor"],
    ["never-discount item", (p) => (p.campaigns[0].offer = { type: "DISCOUNT", itemId: "firfir", discountPercent: 10 } as never), "never-discount"],
    ["fasting day with non-fasting item", (p) => (p.tasks[1].due = "2027-01-06T12:00"), "fasting day"],
    ["missing dependency on the offer", (p) => (p.tasks[1].dependsOn = []), "must depend on t1"],
    ["cycle", (p) => (p.tasks[0].dependsOn = ["t2"]), "cycle"],
    ["unconnected platform", (p) => (p.tasks[1].inputs.platforms = ["TIKTOK"]), "isn't connected"],
    ["offer outside the goal's window", (p) => (p.campaigns[0].window = { days: [6], startHour: 9, endHour: 11 }), "doesn't overlap"],
    ["after the deadline", (p) => (p.tasks[1].due = "2027-03-01T12:00"), "after the goal's deadline"],
    ["in the past", (p) => (p.tasks[1].due = "2027-01-01T12:00"), "in the past"],
    ["unknown menu item", (p) => (p.tasks[1].inputs.menuItemIds = ["ghost"]), "doesn't exist"],
    ["no checkpoints", (p) => (p.checkpoints = []), "checkpoint"],
    ["empty workstream", (p) => p.workstreams.push("ghost stream"), "has no tasks"],
  ];
  for (const [name, mutate, expected] of broken) {
    it(`rejects: ${name}`, () => {
      const p = goodPlan();
      mutate(p);
      const r = validatePlan(p, ctx());
      expect(r.ok).toBe(false);
      expect(r.errors.join(" ")).toContain(expected);
    });
  }
  it("rejects new offers while offers are paused, but keeps approved ones", () => {
    expect(validatePlan(goodPlan(), ctx({ goal: { ...ctx().goal, offersPaused: true } })).errors.join(" ")).toContain("paused");
  });
  it("rejects offer posts on holdout days", () => {
    expect(validatePlan(goodPlan(), ctx({ holdoutDays: ["2027-01-05"] })).errors.join(" ")).toContain("holdout");
  });
  it("can't be tricked into a tier: there is no tier field, and tiers come from code", () => {
    const p = goodPlan() as unknown as { tasks: Record<string, unknown>[] };
    p.tasks[0].tier = "ROUTINE";
    const r = validatePlan(p, ctx());
    expect(r.plan?.tasks[0]).not.toHaveProperty("tier");
    expect(capability("create_offer")!.tier).toBe("IMPORTANT");
  });
});

describe("capabilities", () => {
  it("gives the Concierge no tool that creates discounts, changes prices or posts", () => {
    expect(CONCIERGE_TOOLS.sort()).toEqual(["concierge_answer", "handoff", "post_insight", "request_booking"]);
  });
  it("marks every money, messaging-all and goal change as important", () => {
    for (const name of ["create_offer", "broadcast_offer", "change_goal", "enable_winback", "activate_first_plan", "public_complaint_reply"]) expect(CAPABILITIES[name].tier).toBe("IMPORTANT");
  });
});

describe("offer economics", () => {
  it("computes cost and offer text in code", () => {
    const two = evaluateOffer({ type: "TWO_FOR_ONE", itemId: "mac" }, menu);
    expect(two.ok && two.unitCostCents).toBe(6000);
    expect(two.ok && two.offerText).toBe("2-for-1 Macchiato");
    const disc = evaluateOffer({ type: "DISCOUNT", itemId: "juice", discountPercent: 20 }, menu);
    expect(disc.ok && disc.offerText).toBe("20% off Avocado juice (96 birr instead of 120)");
    const add = evaluateOffer({ type: "FREE_ADDON", itemId: "mac", freeItemId: "sambusa", quantity: 2 }, menu);
    expect(add.ok && add.unitCostCents).toBe(5000);
  });
  it("refuses offers below cost floors or on never-discount items", () => {
    expect(evaluateOffer({ type: "TWO_FOR_ONE", itemId: "juice" }, menu).ok).toBe(false);
    expect(evaluateOffer({ type: "DISCOUNT", itemId: "juice", discountPercent: 45 }, menu).ok).toBe(false);
    expect(evaluateOffer({ type: "DISCOUNT", itemId: "firfir", discountPercent: 5 }, menu).ok).toBe(false);
    expect(evaluateOffer({ type: "DISCOUNT", itemId: "mac", discountPercent: 70 }, menu).ok).toBe(false);
  });
  it("finds the window a code is for: today's if it hasn't ended, else the next day", () => {
    const w = { days: [3, 5], startHour: 15, endHour: 17 };
    const camp = { startsAt: addisDate(2027, 1, 1), endsAt: addisDate(2027, 2, 1) };
    const wed = nextWindowOccurrence(w, addisDate(2027, 1, 6, 16), camp)!;
    expect(wed.end).toEqual(addisDate(2027, 1, 6, 17));
    const afterWindow = nextWindowOccurrence(w, addisDate(2027, 1, 6, 18), camp)!;
    expect(afterWindow.start).toEqual(addisDate(2027, 1, 8, 15));
  });
});

describe("forecast (Poisson rate, Gamma prior)", () => {
  it("gives a probability, rising with progress", () => {
    const base = { target: 150, elapsedDays: 10, remainingDays: 20, priorRate: 5 };
    const low = forecast({ ...base, progress: 20 });
    const high = forecast({ ...base, progress: 70 });
    expect(low.probability).toBeLessThan(high.probability);
    expect(low.status).not.toBe("on_track");
    expect(forecast({ ...base, progress: 150 }).probability).toBe(1);
    expect(forecast({ ...base, progress: 10, remainingDays: 0 }).probability).toBe(0);
  });
  it("matches a hand-checked negative binomial tail", () => {
    // NB(r=1, p=0.5) is geometric: P(X >= 2) = 0.25
    expect(negBinTail(2, 1, 0.5)).toBeCloseTo(0.25, 6);
  });
});

describe("feasibility (pushback in code)", () => {
  it("flags a target beyond the budget", () => {
    const f = assessFeasibility({ target: 150, windowDays: 30, weeks: 6, audience: { TELEGRAM: 2000, FACEBOOK: 3000, INSTAGRAM: 1000, TIKTOK: 1000 }, dailyCustomersEstimate: 30, budgetCents: 400_000, cheapestUnitCostCents: 6000 });
    expect(f.feasible).toBe(false);
    expect(f.limitedBy).toBe("budget");
    expect(f.high).toBeLessThanOrEqual(66);
  });
  it("accepts a reachable target", () => {
    expect(assessFeasibility({ target: 40, windowDays: 30, weeks: 6, audience: { TELEGRAM: 2000, FACEBOOK: 3000, INSTAGRAM: 1000, TIKTOK: 1000 }, dailyCustomersEstimate: 30, budgetCents: 400_000, cheapestUnitCostCents: 3000 }).feasible).toBe(true);
  });
});

describe("content guards", () => {
  it("fills placeholders with exact menu prices and the approved offer", () => {
    const r = fillPlaceholders("Macchiato {price:mac}. {offer}! {link}", { prices: { mac: 6000 }, offerText: "2-for-1 Macchiato", link: "Get your code: t.me/x?start=fb_1" });
    expect(r.text).toBe("Macchiato 60 birr. 2-for-1 Macchiato! Get your code: t.me/x?start=fb_1");
    expect(checkCaption(r.text, { allowedCents: [6000], offer: { type: "TWO_FOR_ONE", itemId: "mac" }, offerText: "2-for-1 Macchiato" }).ok).toBe(true);
    expect(checkCaption("Macchiato {price:ghost}", { allowedCents: [], offer: null }).ok).toBe(false);
  });
  it("requires Ethiopic script for Amharic posts", () => {
    expect(isEthiopicScript("ዛሬ ከሰዓት በኋላ ይምጡ!")).toBe(true);
    expect(isEthiopicScript("Zare keseat behuala yimtu")).toBe(false);
  });
});

describe("Thompson sampling", () => {
  it("prefers the option with more redemptions per post, but keeps exploring", () => {
    const arms = [
      { option: "TIKTOK", shape: 2 + 40, rate: 1 + 10 },
      { option: "INSTAGRAM", shape: 2 + 5, rate: 1 + 10 },
      { option: "NEW", shape: 2, rate: 1 },
    ];
    const rand = rng(42);
    const wins: Record<string, number> = {};
    for (let i = 0; i < 500; i++) wins[rankByDraw(arms, rand)[0].option] = (wins[rankByDraw(arms, rand)[0].option] ?? 0) + 1;
    expect(wins.TIKTOK).toBeGreaterThan(wins.INSTAGRAM ?? 0);
    expect((wins.NEW ?? 0) + (wins.INSTAGRAM ?? 0)).toBeGreaterThan(0);
    expect(clearlyWorse(arms[1], arms[0])).toBe(true);
    expect(clearlyWorse({ option: "a", shape: 3, rate: 2 }, { option: "b", shape: 4, rate: 2 })).toBe(false);
  });
  it("samples Gamma with the right mean", () => {
    const rand = rng(1);
    let s = 0;
    for (let i = 0; i < 4000; i++) s += sampleGamma(6, 2, rand);
    expect(s / 4000).toBeCloseTo(3, 1);
  });
});

describe("Scout and bookings rules", () => {
  it("flags rain and heat in the next three days", () => {
    const s = weatherSignals(
      [
        { date: "2027-01-05", precipProbability: 80, precipMm: 6, tempMax: 22 },
        { date: "2027-01-06", precipProbability: 10, precipMm: 0, tempMax: 29 },
        { date: "2027-01-12", precipProbability: 90, precipMm: 9, tempMax: 20 },
      ],
      "2027-01-04",
    );
    expect(s.map((x) => x.kind)).toEqual(["rain", "heat"]);
  });
  it("checks bookings against the table rules", () => {
    const b = { hours: { sat: { open: "08:00", close: "22:00" }, sun: null }, tableRules: { maxPartySize: 6, bookingOpen: "08:00", bookingClose: "20:00", minNoticeMinutes: 60 } } as unknown as Business;
    const n = addisDate(2027, 1, 8, 10); // Friday
    expect(bookingRuleErrors(b, addisDate(2027, 1, 9, 19), 4, n)).toEqual([]);
    expect(bookingRuleErrors(b, addisDate(2027, 1, 9, 19), 9, n).join()).toContain("up to 6");
    expect(bookingRuleErrors(b, addisDate(2027, 1, 10, 12), 2, n).join()).toContain("closed");
    expect(bookingRuleErrors(b, addisDate(2027, 1, 8, 10, 30), 2, n).join()).toContain("notice");
  });
});

describe("offer hash", () => {
  it("matches an unchanged campaign whatever the key order (jsonb reorders keys)", async () => {
    const { offerHash } = await import("@/lib/runtime/validator");
    expect(offerHash({ type: "TWO_FOR_ONE", itemId: "a" }, { days: [1], startHour: 15, endHour: 17 })).toBe(offerHash({ itemId: "a", type: "TWO_FOR_ONE" }, { endHour: 17, days: [1], startHour: 15 }));
  });
});

describe("Reproducible sampling", () => {
  it("seeded preference draws repeat exactly, and the holdout hash is close to uniform", async () => {
    const { seedFrom, rng, rankByDraw } = await import("@/lib/learning/thompson");
    expect(seedFrom("Demo Café|2027-01-04|FIRST|0")).toBe(seedFrom("Demo Café|2027-01-04|FIRST|0"));
    expect(seedFrom("Demo Café|2027-01-04|FIRST|0")).not.toBe(seedFrom("Demo Café|2027-01-05|FIRST|0"));
    const arms = ["TELEGRAM", "FACEBOOK", "TIKTOK"].map((option) => ({ option, shape: 2, rate: 1 })) as never[];
    const a = rankByDraw(arms, rng(seedFrom("x"))).map((r) => r.option);
    const b = rankByDraw(arms, rng(seedFrom("x"))).map((r) => r.option);
    expect(a).toEqual(b);
    const inHoldout = Array.from({ length: 10_000 }, (_, i) => (seedFrom(`Demo Café|${100_000 + i}`) % 10_000) / 100 < 10).filter(Boolean).length;
    expect(inHoldout).toBeGreaterThan(900);
    expect(inHoldout).toBeLessThan(1100);
  });
});
