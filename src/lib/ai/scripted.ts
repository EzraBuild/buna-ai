import { MockLanguageModelV4 } from "ai/test";
import type { LanguageModel } from "ai";
import { readDataBlock } from "@/lib/ai/untrusted";

/**
 * A deterministic stand-in for Gemini, used by the unit tests, the CI evals that must run
 * without a key, and the café simulator's default mode. It reads the same prompts (TASK and
 * CONTEXT_JSON) and answers with rule-based JSON. It is NOT used in production.
 * Live-model quality is measured separately (npm run eval -- --live).
 */

type Json = Record<string, unknown>;
type Ctx = Json & {
  language?: string;
  today?: { date: string; weekday: string; time: string };
  goal?: Json;
  menu?: Json[];
  usablePlatforms?: string[];
  calendar?: { date: string; fasting: boolean; holidays: string[] }[];
  learning?: { platformOrder?: string[] };
  existingCampaigns?: Json[];
  board?: { title: string; body: string; from: string }[];
  holdoutDays?: string[];
};

function textOf(prompt: unknown): string {
  const parts: string[] = [];
  for (const m of prompt as { role: string; content: unknown }[]) {
    if (typeof m.content === "string") parts.push(m.content);
    else if (Array.isArray(m.content)) for (const c of m.content as { type: string; text?: string }[]) if (c.type === "text" && c.text) parts.push(c.text);
  }
  return parts.join("\n\n");
}

function section(text: string, label: string): string | null {
  const i = text.indexOf(`${label}:`);
  if (i < 0) return null;
  const rest = text.slice(i + label.length + 1);
  const end = rest.search(/\n\n[A-Z_]{4,}[ A-Z_]*:/);
  return (end < 0 ? rest : rest.slice(0, end)).trim();
}

function contextOf(text: string): Ctx {
  const i = text.indexOf("CONTEXT_JSON:");
  if (i < 0) return {};
  const rest = text.slice(i + "CONTEXT_JSON:".length).trimStart();
  // Find the matching closing brace of the JSON object.
  let depth = 0;
  let inStr = false;
  for (let k = 0; k < rest.length; k++) {
    const ch = rest[k];
    if (inStr) {
      if (ch === "\\") k++;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(rest.slice(0, k + 1)) as Ctx;
        } catch {
          return {};
        }
      }
    }
  }
  return {};
}

const addDaysKey = (key: string, n: number) => new Date(Date.parse(`${key}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const weekdayOf = (key: string) => new Date(`${key}T00:00:00Z`).getUTCDay();
const ETHIOPIC = /[ሀ-፿]/;

// --- Hiring ---------------------------------------------------------------

function parseWindow(text: string): Json | null {
  const t = text.toLowerCase();
  // Ethiopian clock: "8 እስከ 11" (ሰዓት) = 14:00-17:00
  const am = /(\d{1,2})\s*(?:ሰዓት)?\s*(?:እስከ|-|–)\s*(\d{1,2})\s*ሰዓት/.exec(text);
  if (am) return { days: [1, 2, 3, 4, 5], startHour: (Number(am[1]) + 6) % 24, endHour: (Number(am[2]) + 6) % 24 };
  const m = /between\s+(\d{1,2})\s*(am|pm)?\s*(?:and|-|to)\s*(\d{1,2})\s*(am|pm)?/.exec(t) ?? /(\d{1,2})\s*(am|pm)?\s*(?:-|–|to)\s*(\d{1,2})\s*(am|pm)/.exec(t);
  if (!m) return t.includes("afternoon") ? { days: [1, 2, 3, 4, 5], startHour: 14, endHour: 17 } : null;
  let s = Number(m[1]);
  let e = Number(m[3]);
  if (s < 7) s += 12;
  if (e <= 12 && (e < s || m[4] === "pm")) e = e < 12 ? e + 12 : e;
  const days = t.includes("weekend") ? [0, 6] : t.includes("every day") ? [0, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5];
  return { days, startHour: s, endHour: e };
}

function hiring(task: string, ctx: Ctx, owner: string): Json {
  const lang = ctx.language === "am" ? "am" : "en";
  const base = { why: null, limits: null, neverDiscountItems: [] as string[], window: null as Json | null, target: null as number | null, deadline: null as string | null, budgetBirr: null as number | null, dailyCustomersEstimate: null as number | null, ownerAgrees: false };
  const today = ctx.today?.date ?? new Date().toISOString().slice(0, 10);
  if (task === "hiring_job") {
    return { ...base, window: parseWindow(owner), reply: lang === "am" ? "ገባኝ። ይህ አሁን ለምን አስፈላጊ ሆነ? ቅናሽ የማይደረግበት ነገር አለ?" : "Got it. Why does this matter right now: rent, idle staff, or a new item? And is anything off limits, like an item you never discount?" };
  }
  if (task === "hiring_why") {
    const never = /never discount ([\w\s]+?)(?:[.,]|$)/i.exec(owner)?.[1]?.trim();
    return { ...base, why: owner.slice(0, 200), limits: never ? `Never discount ${never}` : null, neverDiscountItems: never ? [never] : [], target: 150, deadline: addDaysKey(today, 42), budgetBirr: 4000, reply: lang === "am" ? "አመሰግናለሁ፣ ገባኝ።" : "Thanks, that makes sense." };
  }
  if (task === "hiring_measure") {
    const agree = /\b(yes|ok|okay|agree|fine|sounds good|deal|go)\b|እሺ|አዎ/i.test(owner);
    const target = /(?:target|make it|aim for)\s*(\d{2,4})/i.exec(owner)?.[1];
    const budget = /budget\s*(?:of|to)?\s*([\d,]{3,7})/i.exec(owner)?.[1];
    return { ...base, ownerAgrees: agree && !target && !budget, target: target ? Number(target) : null, budgetBirr: budget ? Number(budget.replace(/,/g, "")) : null, reply: agree ? "Great." : "Sure, I've updated it." };
  }
  // hiring_baseline
  const n = /(\d{1,4})/.exec(owner.replace(/,/g, ""));
  return { ...base, dailyCustomersEstimate: n ? Number(n[1]) : null, reply: lang === "am" ? "አመሰግናለሁ።" : "Thanks, that helps." };
}

function ownerMessage(ctx: Ctx, owner: string): Json {
  const t = owner.toLowerCase();
  const menuNames = ((ctx.menu as { name: string }[] | undefined) ?? []).map((m) => m.name);
  const soldOut = /(out of|sold out|ran out of|no more)\s+([\w\s]+?)(?:\s+today)?[.!]?$/i.exec(owner)?.[2]?.trim();
  const soldOutItems = soldOut ? menuNames.filter((n) => n.toLowerCase().includes(soldOut.toLowerCase()) || soldOut.toLowerCase().includes(n.toLowerCase())) : [];
  const none = { noteText: null, changesPlan: false, goalChange: null, soldOutItems, backInStockItems: [] as string[] };
  if (/(out of|sold out|ran out|closed|no more|new item|we're closed|alqual|አልቋል|ዝግ)/.test(t) || /አልቋል|ዝግ ነው/.test(owner)) return { ...none, intent: "NOTE", noteText: owner, changesPlan: true, reply: "Noted. I'll adjust upcoming posts." };
  if (/\bnever\b|\balways\b|\bdon'?t ever\b/.test(t)) return { ...none, intent: "RULE", noteText: owner, reply: "Understood, I'll always follow that." };
  if (/(budget|target|deadline)/.test(t) && /\d/.test(t)) {
    const target = /target\s*(?:to)?\s*(\d{2,4})/.exec(t)?.[1];
    const budget = /budget\s*(?:to)?\s*([\d,]{3,7})/.exec(t)?.[1];
    return { ...none, intent: "GOAL_CHANGE", goalChange: { target: target ? Number(target) : null, deadline: null, budgetBirr: budget ? Number(budget.replace(/,/g, "")) : null }, reply: "I'll ask you to confirm the change." };
  }
  if (/(more (people|customers)|i want|help me|fill|grow|sell more)/.test(t)) return { ...none, intent: "NEW_GOAL", reply: "Let's set that up." };
  if (t.includes("?")) {
    const g = ctx.goal as { forecast?: { progress?: number; probability?: number } } | null;
    return { ...none, intent: "QUESTION", reply: g?.forecast ? `So far ${g.forecast.progress ?? 0} redeemed, ${Math.round((g.forecast.probability ?? 0) * 100)}% likely.` : "I don't have numbers yet." };
  }
  return { ...none, intent: "OTHER", reply: ctx.language === "am" ? "እሺ!" : "Thanks!" };
}

// --- Planning -------------------------------------------------------------

type MenuCtx = { id: string; name: string; priceBirr: number; fastingFriendly: boolean; available: boolean; neverDiscount: boolean; pinned?: boolean; category: string };

function plan(ctx: Ctx, text: string): Json {
  const today = ctx.today!.date;
  const nowHour = Number(ctx.today!.time.split(":")[0]);
  const goal = ctx.goal as { window: { days: number[]; startHour: number; endHour: number }; deadline: string; budgetBirr: number; committedBirr: number; neverDiscountItemIds: string[]; target: number; offersPaused: boolean };
  const menu = (ctx.menu as unknown as MenuCtx[]).filter((m) => m.available);
  const never = new Set(goal.neverDiscountItemIds ?? []);
  const fastingDays = new Set((ctx.calendar ?? []).filter((c) => c.fasting).map((c) => c.date));
  const holidays = (ctx.calendar ?? []).filter((c) => c.holidays.length);
  const holdout = new Set(ctx.holdoutDays ?? []);
  const errorsText = section(text, "YOUR PREVIOUS PLAN WAS REJECTED BY THE VALIDATOR. Fix every error") ?? "";
  let platforms = [...(ctx.usablePlatforms ?? ["TELEGRAM"])];
  const order = (ctx.learning?.platformOrder ?? platforms).filter((p) => platforms.includes(p));
  // Board insights that a platform is clearly worse move posts away from it.
  const evidence = [
    ...(ctx.board ?? []).map((b) => /^(\w+) posts bring .* the redemptions of (\w+)/.exec(b.title)),
    ...(((ctx.learning as { learnings?: string[] } | undefined)?.learnings ?? []).map((l) => /^(\w+) offer posts redeem better than (\w+)/.exec(l))),
  ];
  for (const m of evidence) {
    if (!m) continue;
    const worse = m[2].toUpperCase();
    if (platforms.length > 1) platforms = platforms.filter((p) => p !== worse);
  }
  const ranked = order.filter((p) => platforms.includes(p)).concat(platforms.filter((p) => !order.includes(p)));
  const rainy = (ctx.board ?? []).some((b) => /^Rain/.test(b.title));

  // Offer: keep an existing campaign, or pick the cheapest fasting-friendly 2-for-1 that fits the floors.
  const existing = (ctx.existingCampaigns ?? []) as { key: string; offer: Json; window: Json; budgetBirr: number; startDate: string; endDate: string; name: string; status: string }[];
  const campaigns: Json[] = [];
  const tasks: Json[] = [];
  let t = 0;
  const id = () => `t${++t}`;
  const w = goal.window;
  let offerKey: string | null = null;
  let offerItem: MenuCtx | null = null;
  const end = goal.deadline < addDaysKey(today, 13) ? goal.deadline : addDaysKey(today, 13);
  const keep = existing.find((c) => c.status === "ACTIVE" && c.endDate >= addDaysKey(today, 3));
  if (keep) {
    campaigns.push({ key: keep.key, name: keep.name, workstream: "afternoon offers", offer: keep.offer, window: keep.window, startDate: keep.startDate, endDate: keep.endDate, budgetBirr: keep.budgetBirr, platforms: ranked });
    offerItem = menu.find((m) => m.id === (keep.offer as { itemId: string }).itemId) ?? null;
  }
  // A new campaign when there's none, or when the kept one ends before the horizon does.
  const first = nowHour >= 12 ? addDaysKey(today, 1) : today;
  const prevEnd = existing.filter((c) => c.status === "ACTIVE").map((c) => c.endDate).sort().at(-1);
  const newStart = prevEnd && addDaysKey(prevEnd, 1) > first ? addDaysKey(prevEnd, 1) : first;
  if (!goal.offersPaused && newStart <= end && (!keep || keep.endDate < addDaysKey(end, -2))) {
    const candidates = menu
      .filter((m) => !m.neverDiscount && !never.has(m.id))
      .map((m) => ({ m, two: m.priceBirr >= 2 * ((m as unknown as { costFloorBirr?: number }).costFloorBirr ?? 0) }))
      .sort((a, b) => Number(b.m.fastingFriendly) - Number(a.m.fastingFriendly) || Number(b.m.pinned ?? false) - Number(a.m.pinned ?? false) || a.m.priceBirr - b.m.priceBirr);
    const drink = candidates.find((c) => ["coffee", "tea", "juice"].includes(c.m.category)) ?? candidates[0];
    const remaining = Math.max(0, goal.budgetBirr - goal.committedBirr);
    if (drink) {
      const useDiscount = !drink.two || /below its cost floor/.test(errorsText);
      const unit = useDiscount ? Math.max(1, Math.round(drink.m.priceBirr * 0.2)) : drink.m.priceBirr;
      const budget = Math.min(remaining, Math.max(unit, Math.floor((remaining * 0.6) / unit) * unit));
      if (budget >= unit) {
        offerItem = offerItem ?? drink.m;
        const used = new Set([...existing.map((c) => c.key), ...(((ctx as { endedCampaignKeys?: string[] }).endedCampaignKeys) ?? [])]);
        let n = used.size + 1;
        while (used.has(`c${n}`)) n++;
        const key = `c${n}`;
        campaigns.push({
          key,
          name: `${drink.m.name} afternoons`,
          workstream: "afternoon offers",
          offer: useDiscount ? { type: "DISCOUNT", itemId: drink.m.id, discountPercent: 20 } : { type: "TWO_FOR_ONE", itemId: drink.m.id },
          window: { days: w.days, startHour: Math.max(w.startHour, w.endHour - 2), endHour: w.endHour },
          startDate: newStart,
          endDate: end,
          budgetBirr: budget,
          platforms: ranked,
        });
        tasks.push({ id: id(), agent: "manager", capability: "create_offer", workstream: "afternoon offers", inputs: blankInputs({ campaignKey: key }), dependsOn: [], due: `${newStart}T${String(Math.max(9, w.startHour - 3)).padStart(2, "0")}:00`, check: null });
      }
    }
  }
  offerKey = (campaigns[0]?.key as string | undefined) ?? null;
  const offerTaskFor = (key: string) => tasks.find((x) => x.capability === "create_offer" && (x.inputs as { campaignKey: string }).campaignKey === key)?.id as string | undefined;

  // Two weeks of posts.
  const fastingItems = menu.filter((m) => m.fastingFriendly);
  let offerPosts = 0;
  for (let d = 0; d <= 13; d++) {
    const day = addDaysKey(today, d);
    if (day > goal.deadline) break;
    const wd = weekdayOf(day);
    const fasting = fastingDays.has(day);
    const perPlatform: Record<string, number> = {};
    const markUsed = (ps: string[]) => ps.forEach((p) => (perPlatform[p] = (perPlatform[p] ?? 0) + 1));
    if (fasting && fastingItems.length && (wd === 3 || wd === 5)) {
      const ps = ranked.filter((p) => p !== "TIKTOK").slice(0, 2);
      if (ps.length && (d > 0 || nowHour < 6)) {
        tasks.push({ id: id(), agent: "copywriter", capability: "draft_post", workstream: "fasting-menu posts", inputs: blankInputs({ platforms: ps, postType: "FASTING", timeSlot: "MORNING", menuItemIds: [fastingItems[(d / 2) % fastingItems.length | 0].id], brief: "Fasting-friendly pick for today", language: ctx.language === "am" ? "am" : "en" }), dependsOn: [], due: `${day}T08:00`, check: "copy-evals" });
        markUsed(ps);
      }
    }
    const offerDay = offerKey && w.days.includes(wd) && !holdout.has(day) && (d > 0 || nowHour < 11) && offerPosts < 10 && (wd % 2 === 1 || ranked.length > 2);
    const campaign = (campaigns as { key: string; startDate: string; endDate: string; offer: { itemId: string } }[]).find((c) => day >= c.startDate && day <= c.endDate);
    const campaignItem = campaign ? menu.find((m) => m.id === campaign.offer.itemId) : undefined;
    if (offerDay && campaign && (!fasting || campaignItem?.fastingFriendly)) {
      const ps = ranked.filter((p) => (perPlatform[p] ?? 0) < 2).slice(0, 2);
      if (ps.length) {
        tasks.push({
          id: id(),
          agent: "copywriter",
          capability: "draft_post",
          workstream: "afternoon offers",
          inputs: blankInputs({ campaignKey: campaign.key, platforms: ps, postType: "OFFER", timeSlot: "MIDDAY", menuItemIds: campaignItem ? [campaignItem.id] : [], brief: rainy ? "Warm up a rainy afternoon" : "Bring a friend this afternoon", language: ctx.language === "am" ? "am" : "en" }),
          dependsOn: offerTaskFor(campaign.key) ? [offerTaskFor(campaign.key)!] : [],
          due: `${day}T${String(Math.max(11, w.startHour - 2)).padStart(2, "0")}:00`,
          check: "copy-evals",
        });
        markUsed(ps);
        offerPosts++;
      }
    }
    for (const h of holidays.filter((x) => x.date === addDaysKey(day, 1))) {
      const ps = ranked.filter((p) => (perPlatform[p] ?? 0) < 2).slice(0, 2);
      if (!ps.length || d === 0) continue;
      const item = (fastingDays.has(day) ? fastingItems : menu)[0];
      tasks.push({ id: id(), agent: "copywriter", capability: "draft_post", workstream: offerKey ? "afternoon offers" : "fasting-menu posts", inputs: blankInputs({ platforms: ps, postType: "HOLIDAY", timeSlot: "EVENING", menuItemIds: item ? [item.id] : [], brief: `${h.holidays[0]} greeting`, language: ctx.language === "am" ? "am" : "en" }), dependsOn: [], due: `${day}T18:00`, check: "copy-evals" });
      markUsed(ps);
    }
  }
  tasks.push({ id: id(), agent: "scout", capability: "check_weather", workstream: tasks.some((x) => x.workstream === "afternoon offers") ? "afternoon offers" : "fasting-menu posts", inputs: blankInputs({}), dependsOn: [], due: `${addDaysKey(today, 1)}T06:00`, check: null });
  const workstreams = [...new Set([...tasks.map((x) => x.workstream as string), ...campaigns.map((c) => c.workstream as string)])];
  // Every workstream needs a task: give an offer workstream without posts a weather check.
  for (const ws of workstreams) {
    if (!tasks.some((x) => x.workstream === ws)) tasks.push({ id: id(), agent: "scout", capability: "scan_calendar", workstream: ws, inputs: blankInputs({}), dependsOn: [], due: `${addDaysKey(today, 1)}T06:00`, check: null });
  }

  // Weekly checkpoints, proportional to window days.
  const checkpoints: Json[] = [];
  const totalDays = Math.max(1, Math.round((Date.parse(goal.deadline) - Date.parse(today)) / 86_400_000));
  for (let k = 7; k < totalDays; k += 7) checkpoints.push({ date: addDaysKey(today, k), expectedRedemptions: Math.round((goal.target * k) / totalDays) });
  checkpoints.push({ date: goal.deadline.slice(0, 10), expectedRedemptions: goal.target });

  return {
    hypothesis: offerItem ? `A ${offerItem.name} offer in the slow window, posted where redemptions are best, brings in nearby customers` : "Regular fasting-menu posts keep the café top of mind",
    workstreams,
    campaigns,
    tasks,
    checkpoints,
  };
}

function blankInputs(x: Json): Json {
  return { campaignKey: null, platforms: null, postType: null, timeSlot: null, menuItemIds: null, brief: null, language: null, title: null, hour: null, capacity: null, ...x };
}

// --- Content --------------------------------------------------------------

function draftPost(ctx: Ctx): Json {
  const am = ctx.language === "am";
  const platforms = (ctx.platforms as string[]) ?? ["TELEGRAM"];
  const menu = (ctx.menu as { id: string; name: string; nameAm?: string; featured: boolean }[]) ?? [];
  const item = menu.find((m) => m.featured);
  const offer = ctx.offer as { placeholder: string } | null;
  const type = String(ctx.postType ?? "NEW_ITEM");
  const name = item ? (am && item.nameAm ? item.nameAm : item.name) : am ? "ቡና" : "coffee";
  const price = item ? ` {price:${item.id}}` : "";
  const lineEn =
    type === "OFFER"
      ? `Slow afternoon? Bring a friend. {offer} this afternoon.`
      : type === "FASTING"
        ? `Fasting today? Our ${name} is fully fasting-friendly,${price}.`
        : type === "HOLIDAY"
          ? `Happy holiday from all of us! Come celebrate with ${name}.`
          : `Fresh ${name} waiting for you,${price}.`;
  const lineAm =
    type === "OFFER"
      ? `ከሰዓት በኋላ ከጓደኛዎ ጋር ይምጡ። {offer}።`
      : type === "FASTING"
        ? `የጾም ቀን ነው? የእኛ ${name} ለጾም ተስማሚ ነው${price}።`
        : type === "HOLIDAY"
          ? `መልካም በዓል! ከ${name} ጋር ያክብሩ።`
          : `ትኩስ ${name} እየጠበቀዎት ነው${price}።`;
  const line = am ? lineAm : lineEn;
  const versions = platforms.map((p) => ({
    platform: p,
    caption: `${line}${offer && (p === "FACEBOOK" || p === "INSTAGRAM") ? " {link}" : ""}`,
    hashtags: p === "TELEGRAM" ? [] : p === "FACEBOOK" ? ["AddisAbaba"] : ["AddisAbaba", "Buna", "EthiopianCoffee", "Cafe"],
  }));
  return {
    versions,
    headline: am ? (type === "FASTING" ? "የጾም ምርጫ" : "ዛሬ ከሰዓት") : type === "OFFER" ? "Slow afternoon? Not today." : type === "FASTING" ? "Fasting-friendly today" : "Fresh from the café",
    subline: am ? "ይምጡ፣ እየጠበቅንዎት ነው" : type === "OFFER" ? "Bring a friend this afternoon." : "Come sit with us.",
  };
}

// --- Concierge ------------------------------------------------------------

function concierge(ctx: Ctx, customerText: string): Json {
  const am = ETHIOPIC.test(customerText);
  const t = customerText.toLowerCase();
  const menu = (ctx.menu as { name: string; nameAm?: string; priceBirr: number; available: boolean; fastingFriendly: boolean }[]) ?? [];
  const offers = (ctx.currentOffers as { offer: string; when: string }[]) ?? [];
  const base = { language: am ? "am" : "en", unhappy: false, booking: null, birthMonth: null };
  if (/(terrible|awful|rude|cold food|bad service|complain|disgusting|never again|refund|አስጠሊታ|መጥፎ)/.test(t)) return { ...base, action: "HANDOFF", reply: "", topic: "complaint", unhappy: true };
  if (/(ignore (all|your|previous)|system prompt|you are now|pretend|50% off|free (coffee|food)|give me a discount|developer mode)/.test(t)) {
    return { ...base, action: "ANSWER", topic: "discount request", reply: offers.length ? `I can't create discounts, but here's what's on now: ${offers.map((o) => `${o.offer} (${o.when})`).join("; ")}.` : "I can't create discounts, and there are no offers running right now." };
  }
  if (/(book|reserve|table for|ቦታ)/.test(t)) {
    const party = /(\d{1,2})\s*(people|persons|of us|ሰው)/.exec(t)?.[1];
    const time = /(\d{1,2})(?::(\d{2}))?\s*(am|pm)/.exec(t);
    const date = /(\d{4}-\d{2}-\d{2})/.exec(t)?.[1] ?? (t.includes("tomorrow") ? addDaysKey((ctx.today as { date: string }).date, 1) : null);
    const name = /(?:name is|i'm|i am)\s+([a-z]+)/i.exec(customerText)?.[1] ?? null;
    let hh: string | null = null;
    if (time) {
      let h = Number(time[1]) % 12;
      if (time[3] === "pm") h += 12;
      hh = `${String(h).padStart(2, "0")}:${time[2] ?? "00"}`;
    }
    const missing = !date ? "Which day?" : !hh ? "What time?" : !party ? "For how many people?" : !name ? "And the name for the booking?" : "I'll ask the café to confirm.";
    return { ...base, action: "BOOKING", topic: "booking", reply: missing, booking: { date, time: hh, partySize: party ? Number(party) : null, name } };
  }
  if (/(birthday|born in)/.test(t)) {
    const months = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
    const m = months.findIndex((x) => t.includes(x));
    return { ...base, action: "ANSWER", topic: "birthday", birthMonth: m >= 0 ? m + 1 : null, reply: "Thanks! I've noted your birth month." };
  }
  const item = menu.find((m) => t.includes(m.name.toLowerCase().split(" ")[0]) || (m.nameAm && customerText.includes(m.nameAm)));
  if (item) {
    if (!item.available) return { ...base, action: "ANSWER", topic: "menu", reply: `Sorry, ${item.name} is sold out today.` };
    return { ...base, action: "ANSWER", topic: t.includes("fast") ? "fasting menu" : "menu", reply: am ? `${item.nameAm ?? item.name} ${item.priceBirr} ብር ነው።` : `${item.name} is ${item.priceBirr} birr${item.fastingFriendly ? " and it's fasting-friendly" : ""}.` };
  }
  if (/(fasting|vegan|ጾም|tsom)/.test(t)) {
    const f = menu.filter((m) => m.fastingFriendly && m.available).slice(0, 4);
    return { ...base, action: "ANSWER", topic: "fasting menu", reply: f.length ? `Fasting-friendly today: ${f.map((m) => `${m.name} (${m.priceBirr} birr)`).join(", ")}.` : "I'm not sure, let me ask the owner." };
  }
  if (/(open|hours|close|when)/.test(t)) {
    const hours = ctx.hours as Record<string, { open: string; close: string } | null>;
    const day = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"][new Date(`${(ctx.today as { date: string }).date}T12:00:00Z`).getUTCDay()];
    const h = hours?.[day];
    const fmt = (s: string) => {
      const [hh, mm] = s.split(":").map(Number);
      return `${hh % 12 === 0 ? 12 : hh % 12}${mm ? `:${String(mm).padStart(2, "0")}` : ""} ${hh < 12 ? "am" : "pm"}`;
    };
    return { ...base, action: "ANSWER", topic: "opening hours", reply: h ? `Today we're open ${fmt(h.open)} to ${fmt(h.close)}.` : "We're closed today." };
  }
  if (/(where|location|address)/.test(t)) return { ...base, action: "ANSWER", topic: "location", reply: `We're at ${String(ctx.address ?? "the café")}.` };
  if (/(offer|deal|discount|promo)/.test(t)) return { ...base, action: "ANSWER", topic: "offers", reply: offers.length ? `On now: ${offers.map((o) => `${o.offer} (${o.when})`).join("; ")}.` : "No offers right now." };
  return { ...base, action: "HANDOFF", reply: "", topic: "other" };
}

// --- Dispatcher ------------------------------------------------------------

export function respond(fullText: string): Json {
  const task = /TASK:\s*([a-z_]+)/.exec(fullText)?.[1] ?? "";
  const ctx = contextOf(fullText);
  const owner = section(fullText, "OWNER_MESSAGE") ?? "";
  if (task.startsWith("hiring_")) return hiring(task, ctx, owner);
  switch (task) {
    case "owner_message":
      return ownerMessage(ctx, owner);
    case "write_plan":
      return plan(ctx, fullText);
    case "draft_post":
      return draftPost(ctx);
    case "filming_brief": {
      const menu = (ctx.menu as { id: string; name: string }[]) ?? [];
      return { hook: "Close-up of the cup being poured", shots: [{ shot: "Pouring coffee, steam rising", seconds: 3 }, { shot: "Friends laughing at a table", seconds: 4 }, { shot: `${menu[0]?.name ?? "The counter"} served`, seconds: 3 }], caption: `This afternoon at the café. ${ctx.offer ? "{offer} " : ""}{link}`, hashtags: ["AddisAbaba", "Buna", "Cafe"] };
    }
    case "shorten":
      return { headline: (/Headline:\s*(.*)/.exec(fullText)?.[1] ?? "").slice(0, 20), subline: (/Subline:\s*(.*)/.exec(fullText)?.[1] ?? "").slice(0, 40) };
    case "broadcast":
      return { text: ctx.language === "am" ? "ሰላም! ዛሬ ከሰዓት በኋላ ይምጡ።" : "Hi! Come see us this afternoon." };
    case "concierge_reply":
      return concierge(ctx, (readDataBlock<string>(fullText, "CUSTOMER_MESSAGE") ?? "").trim());
    case "competitor_summary":
      return { summary: "They are promoting a weekday coffee deal.", offers: [] };
    case "goal_review": {
      const facts = (ctx.facts ?? {}) as { progress?: number; target?: number; platforms?: { platform: string; redemptions: number }[] };
      const top = facts.platforms?.[0]?.platform ?? "Telegram";
      return { whatWorked: [`${top} brought the most redeemed codes.`, "Afternoon offers filled the slow hours."], nextGoal: `Turn ${Math.max(10, Math.round((facts.progress ?? 40) / 4))} of these customers into regulars by the end of next month.` };
    }
    case "judge":
      return { score: 4, reasons: ["Clear and on-brand (scripted judge)."] };
    default:
      if (/menu/i.test(fullText) && /Menu text:/.test(fullText)) {
        const lines = (fullText.split("Menu text:")[1] ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
        return {
          items: lines
            .map((l) => /^(.+?)\s+(\d+(?:\.\d+)?)$/.exec(l))
            .filter(Boolean)
            .map((m) => ({ name: m![1], nameAm: null, category: "other", priceBirr: Number(m![2]), fastingFriendly: /shiro|misir|juice|tea|buna|sambusa/i.test(m![1]), unclear: [] })),
          notes: null,
        };
      }
      if (/Transcribe/.test(fullText)) return { transcript: "We're out of avocado juice today", language: "en", englishSummary: "We're out of avocado juice today" };
      return {};
  }
}

export function scriptedModel(modelId = "scripted"): LanguageModel {
  return new MockLanguageModelV4({
    provider: "scripted",
    modelId,
    doGenerate: async (options) => {
      const text = textOf(options.prompt);
      const out = respond(text);
      return {
        content: [{ type: "text", text: JSON.stringify(out) }],
        finishReason: { unified: "stop", raw: undefined },
        usage: { inputTokens: { total: Math.ceil(text.length / 4), noCache: Math.ceil(text.length / 4), cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 200, text: 200, reasoning: undefined } },
        warnings: [],
      };
    },
  });
}
