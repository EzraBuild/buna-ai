# Status

_Last updated: 13 December 2026._

## Summary

Every feature in the design is built: all 8 build steps and every Core, Growth and Stretch item in "The marketing job, mapped". Nothing on the cut line was cut. The production-hardening pass (12 December) is done: every item in the brief is implemented and proved by a test, including eight concurrency proofs on a real Postgres (see "Production hardening audit" and `docs/ENGINEERING.md`). Tests, the integration suite, the eval suite and the simulator run locally and in CI. It's live at https://buna.justsee.me (13 December) with the source at https://github.com/EzraBuild/buna-ai, and a real post has gone out end to end to the demo café's Telegram channel. What's left is a live-model eval run, Facebook, Instagram and TikTok on real accounts, and recording the video.

## Requirements audit

One row per requirement in the assignment brief and per buildable section of DESIGN.md. "Blocked" means it waits on a key, an account or a go-ahead listed under "Not done yet".

| Requirement | Status | Evidence |
| --- | --- | --- |
| Free tiers only, no card | Done | DESIGN.md "Dependencies and cost"; `package.json` |
| At least two free third-party APIs | Done | Gemini (`src/lib/ai`), Telegram Bot API (`src/lib/telegram/api.ts`), Meta Graph and TikTok (`src/lib/platforms`), Open-Meteo (`src/lib/agents/scout.ts`) |
| Never a wrong price | Done | `src/lib/content/guards.ts`; `tests/never.test.ts` |
| Never an invented offer | Done | `src/lib/content/guards.ts`, `src/lib/attribution/offers.ts`; `tests/never.test.ts` |
| Never a redemption lost or counted twice | Done | `src/lib/attribution/redeem.ts`; `tests/never.test.ts`; simulator check "no redemption counted twice" |
| Never an important action without the owner's OK | Done | `src/lib/runtime/policy.ts`, `capabilities.ts`; `tests/never.test.ts`; simulator check |
| Never a message to a customer who didn't opt in | Done | `src/lib/retention`, `src/lib/telegram/customer.ts`; `tests/never.test.ts`; eval `growth-winback-consent` |
| Model output validated with Zod; tiers from code | Done | `src/lib/ai/run.ts`, `src/lib/runtime/capabilities.ts` |
| Every state defined (empty, loading, error, edge) | Done | `src/app/app/loading.tsx`, `error.tsx`, `Empty` states; `docs/screenshots/after/` |
| Idempotent jobs; webhook and tick verify secrets | Done | `src/lib/jobs`, `src/lib/outbox.ts`; `tests/jobs.test.ts`, `tests/routes.test.ts`, `tests/integration/` (ENGINEERING.md 1) |
| Typecheck, lint, tests, evals, simulator, build pass | Done | 157 of 157 tests and 19 of 19 integration tests on a real Postgres (13 Dec, after the review fixes), 41 of 41 evals with all launch gates, 8 of 8 scenarios, `next build`, the bundle scan (`docs/EVALS.md`) |
| Source on GitHub with the README | Done | https://github.com/EzraBuild/buna-ai (public); `dev` and `main` protected, CI on every pull request |
| Live demo on Vercel with a seeded café | Done | https://buna.justsee.me; the demo café's month played locally and copied up; reviewers get a read-only tour ("Live" below) |
| Video, 10–12 minutes | Partial | Script and shot list ready; Ezra records it |
| DESIGN.md, ENGINEERING.md, EVALS.md, STATUS.md | Done | `docs/` |
| How Buna works: the goal loop | Done | Hiring flow (`docs/screenshots/after/hire-*`), `sim/scenarios.ts` |
| The agent team | Done | `src/lib/agents`; Agents screen |
| Plans, progress and replanning | Done | `src/lib/runtime`, `src/lib/agents/analyst.ts`; `tests/goal-loop.test.ts`; simulator |
| The marketing job, mapped (Core, Growth, Stretch) | Done | "Done" table below |
| What the owner sees (Telegram wording) | Done | `src/lib/telegram/messages.ts`, `src/lib/agents/brief.ts`; Telegram sandbox screenshot |
| Channels | Partial | Telegram done and live: on 13 December a post Gemini drafted was approved and published to the demo café's real channel with its claim button. Facebook, Instagram and TikTok are built with a sandbox publisher; real accounts are blocked on the Meta and TikTok apps |
| Measurement: attribution and incrementality | Done | `src/lib/attribution`, `src/lib/analytics/metrics.ts`; Results screen |
| Learning what works | Done | `src/lib/learning/thompson.ts`; Results "What Buna has learned" |
| Ethiopian calendar and fasting days | Done | `src/lib/calendar/ethiopian.ts`; `tests/calendar.test.ts`; Goal & plan calendar |
| Customer concierge | Done | `src/lib/agents/concierge.ts`; `tests/concierge.test.ts`; 13 concierge evals (9 on the café's data, 4 prompt injections) |
| Keeping customers and growing | Done | `src/lib/retention`; growth evals |
| Edge cases and failure modes | Done | Simulator scenarios: sold-out, platform revoked, off track, prompt injection, owner says no |
| Evaluation | Partial | Scripted suite passes; live-model run and judge calibration need the Gemini key and labelled posts |
| System architecture and reliability | Done | `src/lib/jobs`, `src/app/api/tick`; SLOs, alerts and `/api/health` (ENGINEERING.md 6) |
| Data model | Done | `prisma/schema.prisma`, `prisma/migrations` |
| Security and prompt injection | Done | Concierge toolset; customer text as encoded data; injection evals; simulator `prompt-injection`; ENGINEERING.md 3 and 4 |
| Privacy and compliance | Done | `/mydata` (every record), `/delete` (keeps anonymous totals) in `src/lib/customers/privacy.ts`; `/stop`; rotatable token encryption in `src/lib/crypto.ts`; ENGINEERING.md 7 |
| Screens | Done | `src/app/app`; `docs/screenshots/after/` |
| Visual design (redesign brief) | Done | `docs/DESIGN_SYSTEM.md`; `docs/screenshots/after/` |

## Production hardening audit

One row per item in the hardening brief (12 December). Each is explained in `docs/ENGINEERING.md` (section in brackets) with the test that proves it. "Integration" means `tests/integration/`, run on a real Postgres with a real connection pool.

| Item | Status | Proof |
| --- | --- | --- |
| **1. Idempotency** | | |
| Webhook dedupe on `update_id` (unique `processed_updates`), answer 200 fast, slow work queued | Done | [1] `acceptUpdate`; integration "same webhook update three times at once"; `routes.test.ts` |
| Jobs: unique idempotency key, atomic claim (`UPDATE … RETURNING`, `FOR UPDATE SKIP LOCKED`), lease (`lockedUntil`) | Done | [1] `jobs/queue.ts`; integration "three overlapping ticks run every job once" |
| Retries: exponential backoff with jitter, max attempts, dead letter to the board and a developer alert | Done | [1] `backoffMs`, `onDead`; integration "retries with backoff, then a dead letter" |
| Outbox for outside side effects, storing the external id | Done | [1] `outbox.ts` (at most once; uncertain sends never repeated); integration outbox tests; Facebook/Instagram/TikTok publishing through it [5] |
| Code redemption: one conditional update, "Already redeemed at <time>", unique (customer, campaign) for claims | Done | [1] `redeem.ts`, `claim.ts`; integration "six staff redeem one code at once", "100 customers claim twice at once" |
| Loyalty stamps unique per redemption | Done | [1] `stamps.redemptionId` unique, row lock in `addStampTx`; `never.test.ts` |
| Approvals: id in the callback, approving twice does nothing, expired or superseded never run, atomic | Done | [1] `approvals.ts`, `policy.ts`; integration "double-tapped approval", "superseded approval" |
| Replans one at a time per café (`pg_advisory_xact_lock`), plan version optimistic concurrency, executor skips superseded tasks | Done | [1] `plans.ts`; integration "racing replans" |
| Seed is idempotent (upserts only) | Done | [1] `prisma/fixtures.ts`; integration "seed twice" |
| **2. Money and time** | | |
| Integers (santim) everywhere | Done | [2] `money.ts` (`toCents`); `money-time.test.ts` |
| Budget reserved in the same transaction with a conditional update; never negative under concurrency | Done | [2] `budget.ts`; integration `money.test.ts` (8 offers at once, 12 racing reservations, CHECK refuses an overdraft) |
| UTC stored, Addis shown; Ethiopian calendar tested against known dates | Done | [2] `time.ts`, `calendar/ethiopian.ts`; `money-time.test.ts`, `calendar.test.ts` |
| Unique constraints and foreign keys as the last line of defence | Done | [2] CHECK constraints and unique keys in the migrations |
| **3. Security** | | |
| Webhook and tick secrets compared in constant time, else 401 | Done | [3] `safeEqual` (SHA-256 digests); `security.test.ts`, `routes.test.ts` |
| Zod on every input (API routes, Telegram callback data, form posts) | Done | [3] `validate.ts`, `callback-data.ts`, every server action; `security.test.ts` |
| Every query scoped by `businessId`, enforced centrally | Done | [3] `tenant.ts` (Prisma extension) used by every dashboard page and action; `security.test.ts` incl. a schema sync test |
| Owner and staff roles checked against the Telegram id on every action | Done | [3] `router.ts`, `access.ts`; `security.test.ts` "a customer or staff tap does nothing" |
| Meta and TikTok tokens: AES-256-GCM, key from env, key version for rotation | Done | [3] `crypto.ts`, `tokenKeyVersion`, `npm run tokens:rotate`; `security.test.ts` |
| Rate limits per Telegram user (claims, Concierge messages) and per café (daily LLM spend) | Done | [3] `rate-limit.ts` (also per staff member for codes); [4] daily token budget; `security.test.ts`, `llm-safety.test.ts` |
| Security headers and a CSP; secrets out of the client bundle; fetched URLs validated (SSRF) | Done | [3] `security-headers.ts`, `check-client-bundle.ts` (in CI), `http.ts` (`safeFetch`); `security.test.ts` |
| Env vars validated with Zod at startup, failing fast with a clear message | Done | [3] `env.ts` (`envProblems`), `instrumentation.ts`; `security.test.ts` |
| **4. LLM safety** | | |
| Prices never from the model (menu ids, code fills names and prices) | Done | [4] `llm-safety.test.ts` "the Copywriter never writes a price"; `never.test.ts` |
| Zod on every model output, retried with the errors (2 tries), then a visible failure | Done | [4] `run.ts` (`ModelOutputError`); integration `llm.test.ts` |
| Timeouts on every model call, a daily token budget per café with a circuit breaker, a fallback model, a cache keyed by a hash of prompt and inputs | Done | [4] `run.ts`, `circuit.ts`; `llm-safety.test.ts` |
| Prompt version stored per run; fixed settings for eval runs | Done | [4] `agent_runs.promptVersion`, `fixModelSettings(EVAL_SETTINGS)`; `llm-safety.test.ts` |
| Customer text reaches the Concierge only as data; injection cases in the evals | Done | [4] `untrusted.ts` (JSON-encoded data blocks); 4 injection evals; `llm-safety.test.ts` |
| **5. Outside APIs** | | |
| Retry only retryable errors (429, 5xx, timeouts) with backoff, respecting Retry-After | Done | [5] `http.ts` (`withRetry`, `classifyHttp`); `outside-apis.test.ts` |
| Telegram rate limits with a send queue | Done | [5] `telegram/pacer.ts`; `outside-apis.test.ts` |
| A circuit breaker per platform | Done | [5] `platforms/guard.ts`; `outside-apis.test.ts` |
| Expired token detected; the owner gets a reconnect message | Done | [5] `markExpired`, `onPlatformLost`; `outside-apis.test.ts` |
| A timeout on every fetch | Done | [5] `safeFetch`; a test fails on any raw `fetch(` |
| **6. Observability** | | |
| Structured logs with correlation ids (request, job, goal, plan version) | Done | [6] `log.ts`; `observability.test.ts` |
| A trace per agent run; metrics for job latency and failures; the SLOs in the design | Done | [6] `agent_runs` (+ job and request ids), `metrics.ts`; `observability.test.ts` |
| Developer alerts on Telegram; `/api/health` | Done | [6] `alerts.ts`, `checkReliability`, `api/health`; `observability.test.ts` |
| **7. Data and privacy** | | |
| Prisma migrations committed | Done | [7] `prisma/migrations`; CI checks they match the schema |
| Indexes for hot queries (jobs by status and run_at, codes, redemptions, claims) | Done | [7] `*_hot_query_indexes`; `data.test.ts` |
| `/delete` hard-deletes personal data with cascades, keeping anonymous totals | Done | [7] `customers/privacy.ts`; `privacy.test.ts` |
| `/mydata` returns exactly what's stored | Done | [7] `privacy.test.ts` |
| **8. Proof in CI** | | |
| Two concurrent redemptions → one succeeds | Done | integration `idempotency.test.ts` (six at once) |
| Two overlapping ticks → every job runs once | Done | integration (three ticks, 40 jobs) |
| Same webhook update twice → processed once | Done | integration (three at once, plus a late redelivery) |
| Double-tapped approval → the action runs once | Done | integration |
| Concurrent offers against one budget → never negative | Done | integration `money.test.ts` |
| Crash mid-job → the lease expires and the job completes once | Done | integration |
| Model returns a bad schema → retried, then fails visibly | Done | integration `llm.test.ts` |
| 100 concurrent claims → no errors, no duplicates | Done | integration |
| A pull request can't merge if they fail | Done | Branch protection on `dev` and `main` requires `test` and `integration`, for admins too (README "CI/CD") |

## Done

| Step | What works | Where |
| --- | --- | --- |
| 1. Foundations | Next.js 16 + Prisma 7 (every table in the design) + Better Auth (Google). Telegram webhook (secret token, idempotent by update id), owner and staff linking by deep link, channel linking when the owner adds the bot as admin. Setup: menu-photo and pasted-menu import with Gemini (owner checks every item, unclear fields highlighted), voice import (past posts), voice notes transcribed in Telegram. | `src/app/app/setup`, `src/lib/telegram`, `src/lib/agents/reader.ts` |
| 2. Hiring chat | Job → why → measure (Agree button) → baseline. Ethiopian clock time understood. Feasibility pushback computed in code (audience, capacity, budget) with a range Buna can commit to. | `src/lib/agents/manager/hiring.ts`, `src/lib/goals` |
| 3. Plans and the gate | Typed plans (Zod), the validator (capabilities, agents, DAG, dates, platforms, budget, cost floors, never-discount, fasting, holdout days, holiday coverage), two tries then the owner is asked. Durable executor (jobs with idempotency keys, `FOR UPDATE SKIP LOCKED`, backoff, stuck-job recovery). One policy gate: tiers from code, approvals matched by payload hash and run once, never after "no" or a missed deadline; customer-derived requests can't trigger important actions. | `src/lib/runtime` |
| 4. Content and attribution | Copywriter (EN/AM, one call for all platforms, placeholders for prices and offers, checked twice), Designer (Satori + Noto Sans Ethiopic, 1080×1350 and 1080×1920, text-fit returns to the Copywriter), owner review in Telegram (approve, edit, skip), Telegram channel posts with per-post tracked buttons, offer links per platform, codes (one per account per campaign, budget-reserving), staff redemption (exactly once), TikTok code words, kits. | `src/lib/agents/copywriter.ts`, `designer.ts`, `src/lib/content`, `src/lib/attribution` |
| 5. Tracking | Analyst: progress in the goal's window, Poisson–Gamma forecast (probability, on track / at risk / off track), checkpoints with a replan under 70%, offers paused after two checkpoints under 20% with an honest note, stalled-campaign and platform-comparison insights, Thompson-sampling updates, learnings. Replans with diffs and reasons; at most once a day except owner notes and failures. The daily brief, built in code. Weekly report. | `src/lib/agents/analyst.ts`, `brief.ts`, `src/lib/analytics`, `src/lib/learning` |
| 6. Channels and agents | Concierge (grounded answers checked in code, bookings with table rules and owner confirmation, handoff with owner replies relayed, topic insights, injection-proof toolset). Scout (calendar, Open-Meteo weather, competitors' public Telegram channels). Facebook Page and Instagram publishing (Graph API v27, OAuth connect, encrypted tokens, expiry → reconnect + kits + replan). TikTok photo posts to the owner's inbox (Upload mode, 5/day cap, kit fallback). | `src/lib/agents/concierge.ts`, `scout.ts`, `src/lib/platforms` |
| 7. Quality | Café simulator with 8 four-week scenarios; 41 eval cases with a rubric judge (live mode) and Cohen's kappa for calibration; tracing of every agent run (prompt version, inputs, steps, tokens, time) on the Agents screen; CI on GitHub Actions. | `sim/`, `evals/`, `.github/workflows/ci.yml` |
| 8. Retention and privacy | Loyalty card in the bot (stamp on redemption or by card number, reward unlocks itself), ratings with the review link for everyone and low ratings to the owner, win-back (consent, holdout, once a month), birthday-month offers, events with RSVPs, goal review with the next goal and the owner's 1–5 rating, `/mydata`, `/delete`, `/stop`, holdout days and lift from the owner's daily numbers (`/today 45`). | `src/lib/retention`, `src/lib/agents/review.ts`, `src/lib/telegram/customer.ts` |
| Screens | Today, Goal & plan (calendar with fasting days and holidays, checkpoints, every change and why), Post studio, Results (funnels per platform and post, sales vs discount, lift, learnings), Customers, Agents (board, policy-gate log, traces), Quality, Setup. Read-only demo access for reviewers. | `src/app/app` |
| Redesign (12 Dec) | New design system shared with Ezra's other products (`docs/DESIGN_SYSTEM.md`): near-black with a light theme, Geist and Geist Mono with Noto Sans Ethiopic, hairlines with crosshair marks, one crema accent. Landing: split screen with an interactive isometric café (pour → posts → customer → code redeemed), five numbered sections, a loop stepper with the real UI for each step, the team with live snippets, guardrails as UI pieces. Auth: split page, every state. Hiring: conversation plus a goal contract that fills in live, edit any answer, signed on plan approval. Dashboard: full width with a slim sidebar, ⌘K search, live indicator and theme toggle; KPI cards, a redemption heatmap, a live agent feed, the plan timeline; sortable, filterable tables on Results, Customers, Agents and Quality. Checked at 1920, 1440, 1024 and 390 px (the narrower widths in same-origin iframes), both themes on the main screens, with a clean console. | `src/app`, `src/components`, `docs/screenshots/after/` |
| Live (12–13 Dec) | Production at **https://buna.justsee.me** (CNAME at Namecheap → Vercel; buna-ai.vercel.app pages redirect there, `/api` answers on both). Neon Postgres in Frankfurt through the Vercel Marketplace. Deploys only through the Deploy workflow after CI on `main` (migrate, build, bundle scan, deploy, health smoke test, rollback). cron-job.org calls `/api/tick` every 5 minutes with the secret; the Telegram webhook registers itself on the tick. The demo café holds a month played locally through the real runtime and the Telegram sandbox, copied up with `scripts/copy-business.ts` and frozen; linking the owner's real Telegram (13 Dec) put it back on the scheduler, so it drafts posts, asks the owner and sends the brief. | `.github/workflows/deploy.yml`, `next.config.ts`, `scripts/copy-business.ts`, `scripts/demo-freeze.ts` |
| UI (13 Dec) | Square cards with L-corner marks and a faint dot texture on number cards; details, logs, traces and forms in a right-side drawer; short page explanations behind an "i"; tables in pages of ten; Setup as step cards; the brief fits the screen with only the chat scrolling; the Telegram sandbox as four chats; 42 colour themes from tweakcn in Setup → Appearance (colours only, per browser); a goal card in the sidebar. Landing: the animated features (specialists → Manager → brief, platforms, forecast) open "What it does", the café scene pours on a loop. Replies in Telegram and the hiring chat are instant (typing indicator, follow-up jobs run in the same request). | `src/components/drawer.tsx`, `src/components/ui/ink-orbit-features.tsx`, `src/app/themes.css`, `scripts/build-themes.mjs` |
| Fixes from the live run (13 Dec) | Running the live café end to end found four bugs, each fixed with a test or a check: linking the owner never put a real café on the scheduler (only the sandbox did); approving a post that was already due waited out its publish job's back-off (up to 10 minutes) instead of going out at the next tick; Post studio dropped a post waiting for approval from Upcoming once it was an hour past its slot; a skipped post showed a broken image. Dark is now the default theme. | `src/lib/telegram/router.ts`, `src/lib/content/review.ts`, `src/app/app/studio`; `tests/telegram-linking.test.ts`, `tests/post-approval.test.ts` |
| Fixes from a full review (13 Dec) | A review of every screen, route and flow found 21 smaller problems. All are fixed. **Security:** no open redirect after sign-in; unpublished post images need Buna's signed link; OAuth state works once, in the browser that started it. **Correctness:** broadcasts skip the holdout group; a plain `/start` after `/stop` asks for consent again; RSVPs and booking decisions can't race; the owner's counter redemptions replay on retry; kits from a lost platform got a working image link. **Dashboard:** the header shows the scheduler's heartbeat for this café ("Buna checked in 1m ago"); a demo viewer can hire Buna for their own café; sign-in returns to the page you opened; booking errors show as errors; Post studio's note follows the café's level; failed actions show a message instead of the error screen; Setup uses the theme's colours; each page has its own title. **Quality:** the simulator checks each brief's numbers against the database, that nothing goes out on a lost platform or names a sold-out item, and that marketing reaches only opted-in customers outside the holdout; the deploy smoke test also checks the landing page, sign-in on `/app` and the tick secret; the rubric judge reports until it's calibrated. | `src/lib/safe-redirect.ts`, `src/proxy.ts`, `src/lib/content/image-url.ts`, `src/lib/platforms/oauth-state.ts`; `tests/security.test.ts`, `tests/oauth-state.test.ts`, `tests/never.test.ts`, `sim/simulator.ts` |
| Notifications and page height (17 Dec) | Notices moved from the top of Today to a bell in the header of every screen: a count, the full message and its age in a drawer, dismissed one by one or all at once (owners only). The progress chart's screen-reader table no longer stretches the page into empty space, so the sidebar stays in place. | `src/app/app/notifications.tsx`, `src/components/viz.tsx` |

**Tests:** see `docs/EVALS.md` for the latest numbers (Vitest, the eval suite, the simulator).

## Not done yet

| Item | Why | Next step |
| --- | --- | --- |
| Live-model evals | The key is set in production; the live run hasn't been done yet. The scripted-model evals and all tests pass. | `npm run eval -- --live`, then paste the table into `docs/EVALS.md`. |
| Facebook, Instagram, TikTok on real accounts | Needs the Meta and TikTok apps and test accounts. Code paths are built and simulated; kits are the fallback. | Connect in Setup → Platforms; verify the TikTok URL prefix. |
| Judge calibration (kappa ≥ 0.6) | Needs 100 posts labelled by a café owner and Ezra, as the design plans before the pilot. | Label posts, run `kappa()` (`evals/judge.ts`). |
| The video | Recorded by Ezra. | Record it and add the link to the README. |

## Known limitations

- The live demo café's month (90 of 90, on track) was played on a local database and copied up, because playing it over the network to Frankfurt takes hours. It's labelled as simulated in the video.
- In offline mode (no Gemini key, the scripted model) the Concierge can't parse a booking request, so it hands the conversation to the owner; with Gemini it books.
- A post from a plan that was replaced can still be approved from an old Telegram message; it's then held back at publishing ("isn't in the plan that's running now") and the owner is told. Hiding those buttons when a plan is replaced is a follow-up.
- Turbopack's dev server can panic on a stale cache entry (a bundler bug, logged as "task was collected by GC"). Restart `npm run dev` if the page stops loading.

- The demo café's clock runs about 43 days ahead of real time (it keeps moving). Its current offer ends on the café's 26 January; a new offer is an important action, so it waits for the owner's OK in Telegram, and until then a claim answers that the offer has ended.
- One shared bot serves every café (see DESIGN.md "Implementation notes").
- The CSP still allows `'unsafe-inline'` scripts and styles (Next.js inlines its bootstrap). A nonce-based CSP would make every page dynamic; it's a follow-up.
- Telegram send pacing is per server instance. Broadcasts run inside one job, so they're paced; across instances Telegram's 429 (retried after `retry_after`) is the backstop.
- Circuit breakers and rate limits live in Postgres, so each guarded call costs one small query. Fine at pilot scale; a cache in front of them is the next step.
- `/delete` can't reach messages already delivered to the owner's own Telegram (hand-off transcripts).
- The simulator's Scout calls the real Open-Meteo API and public t.me pages (as in production). A stub would make the simulator fully offline.
- Simulated months still vary a little between runs (job timing), but the planner's draws are now seeded, so the steady scenario no longer fails by chance (it did about half the time before).
- Public replies to complaints aren't possible through the APIs used; complaints go to the owner.
- `npm audit` reports a high-severity advisory in the Prisma CLI's dev tooling (`effect`, via `@prisma/config`); it isn't in the runtime bundle. The fix is a Prisma major version change, so it's left for after the assignment.
- Local development uses Prisma's PGlite server, which serialises transactions (`DATABASE_POOL_MAX=1`); CI and production use real Postgres.

## Next (after the assignment)

1. A pilot with three Addis cafés (DESIGN.md "Rollout plan").
2. Meta app review and TikTok audit (start during the pilot).
3. Google Business Profile posts and review replies.
4. Photos from the owner as the base of a post.
