# Status

_Last updated: 12 December 2026._

## Summary

Every feature in the design is built: all 8 build steps and every Core, Growth and Stretch item in "The marketing job, mapped". Nothing on the cut line was cut. Tests, the eval suite and the simulator run locally and in CI. What's left is account set-up with real keys (Neon, Gemini, Telegram, Google, Meta, TikTok), the Vercel deploy, a live-model eval run, and recording the video.

## Done

| Step | What works | Where |
| --- | --- | --- |
| 1. Foundations | Next.js 16 + Prisma 7 (every table in the design) + Better Auth (Google). Telegram webhook (secret token, idempotent by update id), owner and staff linking by deep link, channel linking when the owner adds the bot as admin. Setup: menu-photo and pasted-menu import with Gemini (owner checks every item, unclear fields highlighted), voice import (past posts), voice notes transcribed in Telegram. | `src/app/app/setup`, `src/lib/telegram`, `src/lib/agents/reader.ts` |
| 2. Hiring chat | Job → why → measure (Agree button) → baseline. Ethiopian clock time understood. Feasibility pushback computed in code (audience, capacity, budget) with a range Buna can commit to. | `src/lib/agents/manager/hiring.ts`, `src/lib/goals` |
| 3. Plans and the gate | Typed plans (Zod), the validator (capabilities, agents, DAG, dates, platforms, budget, cost floors, never-discount, fasting, holdout days, holiday coverage), two tries then the owner is asked. Durable executor (jobs with idempotency keys, `FOR UPDATE SKIP LOCKED`, backoff, stuck-job recovery). One policy gate: tiers from code, approvals matched by payload hash and run once, never after "no" or a missed deadline; customer-derived requests can't trigger important actions. | `src/lib/runtime` |
| 4. Content and attribution | Copywriter (EN/AM, one call for all platforms, placeholders for prices and offers, checked twice), Designer (Satori + Noto Sans Ethiopic, 1080×1350 and 1080×1920, text-fit returns to the Copywriter), owner review in Telegram (approve, edit, skip), Telegram channel posts with per-post tracked buttons, offer links per platform, codes (one per account per campaign, budget-reserving), staff redemption (exactly once), TikTok code words, kits. | `src/lib/agents/copywriter.ts`, `designer.ts`, `src/lib/content`, `src/lib/attribution` |
| 5. Tracking | Analyst: progress in the goal's window, Poisson–Gamma forecast (probability, on track / at risk / off track), checkpoints with a replan under 70%, offers paused after two checkpoints under 20% with an honest note, stalled-campaign and platform-comparison insights, Thompson-sampling updates, learnings. Replans with diffs and reasons; at most once a day except owner notes and failures. The daily brief, built in code. Weekly report. | `src/lib/agents/analyst.ts`, `brief.ts`, `src/lib/analytics`, `src/lib/learning` |
| 6. Channels and agents | Concierge (grounded answers checked in code, bookings with table rules and owner confirmation, handoff with owner replies relayed, topic insights, injection-proof toolset). Scout (calendar, Open-Meteo weather, competitors' public Telegram channels). Facebook Page and Instagram publishing (Graph API v27, OAuth connect, encrypted tokens, expiry → reconnect + kits + replan). TikTok photo posts to the owner's inbox (Upload mode, 5/day cap, kit fallback). | `src/lib/agents/concierge.ts`, `scout.ts`, `src/lib/platforms` |
| 7. Quality | Café simulator with 8 four-week scenarios; 40 eval cases with a rubric judge (live mode) and Cohen's kappa for calibration; tracing of every agent run (prompt version, inputs, steps, tokens, time) on the Agents screen; CI on GitHub Actions. | `sim/`, `evals/`, `.github/workflows/ci.yml` |
| 8. Retention and privacy | Loyalty card in the bot (stamp on redemption or by card number, reward unlocks itself), ratings with the review link for everyone and low ratings to the owner, win-back (consent, holdout, once a month), birthday-month offers, events with RSVPs, goal review with the next goal and the owner's 1–5 rating, `/mydata`, `/delete`, `/stop`, holdout days and lift from the owner's daily numbers (`/today 45`). | `src/lib/retention`, `src/lib/agents/review.ts`, `src/lib/telegram/customer.ts` |
| Screens | Today, Goal & plan (calendar with fasting days and holidays, checkpoints, every change and why), Post studio, Results (funnels per platform and post, sales vs discount, lift, learnings), Customers, Agents (board, policy-gate log, traces), Quality, Setup. Read-only demo access for reviewers. | `src/app/app` |

**Tests:** see `docs/EVALS.md` for the latest numbers (Vitest, the eval suite, the simulator).

## Not done yet

| Item | Why | Next step |
| --- | --- | --- |
| Live deploy on Vercel | Needs the Neon database URL, the Telegram bot token, Google OAuth and the Gemini key. | Add the keys, `vercel deploy --prod`, `npm run telegram:setup`, cron-job.org job (README "Deploy"). |
| Live-model evals | Needs `GEMINI_API_KEY`. The scripted-model evals and all tests pass. | `npm run eval -- --live`, then paste the table into `docs/EVALS.md`. |
| Facebook, Instagram, TikTok on real accounts | Needs the Meta and TikTok apps and test accounts. Code paths are built and simulated; kits are the fallback. | Connect in Setup → Platforms; verify the TikTok URL prefix. |
| Judge calibration (kappa ≥ 0.6) | Needs 100 posts labelled by a café owner and Ezra, as the design plans before the pilot. | Label posts, run `kappa()` (`evals/judge.ts`). |
| The video | Recorded by Ezra. | `docs/VIDEO.md` has the script, shot list and checklist. |

## Known limitations

- One shared bot serves every café (see DESIGN.md "Implementation notes").
- Public replies to complaints aren't possible through the APIs used; complaints go to the owner.
- `npm audit` reports a high-severity advisory in the Prisma CLI's dev tooling (`effect`, via `@prisma/config`); it isn't in the runtime bundle. The fix is a Prisma major version change, so it's left for after the assignment.
- Local development uses Prisma's PGlite server, which serialises transactions (`DATABASE_POOL_MAX=1`); CI and production use real Postgres.

## Next (after the assignment)

1. A pilot with three Addis cafés (DESIGN.md "Rollout plan").
2. Meta app review and TikTok audit (start during the pilot).
3. Google Business Profile posts and review replies.
4. Photos from the owner as the base of a post.
