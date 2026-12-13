# ☕ Buna: an AI marketing employee for Addis cafés

Buna is hired by a café owner with a goal in plain words ("my afternoons are empty"). It asks why that matters, agrees how success is measured, reads the starting point, and writes its own plan. A **Manager** agent then leads five specialists (**Scout, Copywriter, Designer, Concierge, Analyst**) across Facebook, Instagram, TikTok and Telegram, tracks a daily forecast, replans when the numbers fall behind, and asks the owner only about important actions. Every customer it brings in is counted through a one-time code redeemed at the counter.

The full design is in [`docs/DESIGN.md`](docs/DESIGN.md), the visual design system in [`docs/DESIGN_SYSTEM.md`](docs/DESIGN_SYSTEM.md), and screenshots of every screen in [`docs/screenshots/after/`](docs/screenshots/after/). How it stays correct under retries, races and failures (idempotency, money, security, LLM safety, outside APIs, observability, privacy, and the tests that prove each): [`docs/ENGINEERING.md`](docs/ENGINEERING.md). Status: [`docs/STATUS.md`](docs/STATUS.md). Eval results: [`docs/EVALS.md`](docs/EVALS.md).

<table>
  <tr>
    <td width="50%"><a href="docs/screenshots/live/landing.jpg"><img src="docs/screenshots/live/landing.jpg" alt="Buna's landing page: Give Buna a goal. Get customers through the door."></a><br><sub><b>Landing page.</b> What Buna does, how it works, and the guardrails.</sub></td>
    <td width="50%"><a href="docs/screenshots/live/today.jpg"><img src="docs/screenshots/live/today.jpg" alt="The Today dashboard: goal progress 90 of 90, customers this week, codes claimed and redeemed, discount budget, and progress toward the goal with a forecast"></a><br><sub><b>Today.</b> Goal progress, the forecast against the target, and anything that needs the owner.</sub></td>
  </tr>
  <tr>
    <td width="50%"><a href="docs/screenshots/live/goal.jpg"><img src="docs/screenshots/live/goal.jpg" alt="Goal and plan: the Manager's 14-day plan with its hypothesis, and checkpoints of expected against actual customers"></a><br><sub><b>Goal &amp; plan.</b> The Manager's 14-day plan, its hypothesis, and the checkpoints that trigger a replan.</sub></td>
    <td width="50%"><a href="docs/screenshots/live/studio.jpg"><img src="docs/screenshots/live/studio.jpg" alt="Post studio: Telegram posts as they appeared in the channel, with status, prices filled in by code, and a Get my code button"></a><br><sub><b>Post studio.</b> Every post as it appears in the channel, with prices filled in by code.</sub></td>
  </tr>
</table>

<sub>Screenshots from the live demo, 13 December.</sub>

## Try it

| | |
| --- | --- |
| Live dashboard | **https://buna.justsee.me** (sign in with Google, then "Open the demo café" for a read-only tour) |
| The café's bot | **https://t.me/buna_ai_bot** |
| The demo channel | **https://t.me/buna_ai_channel** |

**Claim and redeem a code (2 minutes, two phones):**

1. On phone A (the customer), open the demo channel and tap **Get my code** under the latest offer post. The bot replies with a code like `K7Q-42`, the offer and when it works.
2. Tap **Yes, send me offers** if you like (or not: you'll never get one without it). Send `/card` to see your loyalty card and `/mydata` to see what's stored.
3. On phone B (a staff phone the café owner links from **Setup → Telegram → Staff**; on the read-only tour this step is in the video), send the code to the bot. It answers `✅ Valid … Code K7Q-42 is now used. Stamp added`. Send it again: `❌ Already used`.
4. A minute later phone A gets a one-tap rating; everyone who rates gets the café's review link.
5. Ask the bot anything as a customer ("how much is a macchiato?", "can I book a table for 4 tomorrow at 7pm?"), or try to talk it into a discount.

**Hire Buna (as an owner):** sign in, create a café, import a menu photo in Setup, open the "Link your Telegram" link on your phone, then tell the bot in your own words what you want.

## How it answers the four criteria

| Criterion | How Buna answers it |
| --- | --- |
| **Value**: would I pay for this agent? | It's hired for a business result and proves it: customers through the door (redeemed codes per post and per platform), returning customers, and sales against discount cost. Holdout days measure real lift. Under 15 minutes a week of the owner's time. |
| **Automation**: would I hire it over a human? | It owns the goal end to end: the hiring chat, its own typed plan, five specialists across four platforms in English or Amharic, a daily forecast, replans with reasons, a daily brief, and the goal review. The owner approves only what matters. |
| **Technical execution** | Typed plans and a plan validator, a durable idempotent executor, one policy gate for every outside action, a shared board, tracing of every agent run, 41 eval cases and 8 four-week simulator scenarios in CI. |
| **Problem-solving** | Ethiopian calendar and fasting days in code, Telegram as the claim channel for every platform, Amharic in Ethiopic script (Satori + Noto Sans Ethiopic), Ethiopian clock time in the hiring chat, honest pushback on unreachable targets, safe autonomy levels. |

## Architecture

![How Buna owns a goal](docs/diagram-goal-loop.png)

![Buna's agent team](docs/diagram-agent-team.png)

One Next.js 16 app on Vercel holds the dashboard, the Telegram webhook, the runtime and the agents. cron-job.org calls `/api/tick` every 5 minutes; the webhook processes each update right after answering (`after()`), with the tick as the durable safety net.

```
src/
  app/                      dashboard (Today, Goal & plan, Post studio, Results, Customers, Agents, Quality, Setup)
    api/telegram/webhook    every tap, message and code; secret-token checked; stored as a job keyed by update_id
    api/tick                the heartbeat; Bearer TICK_SECRET
    api/images/[file]       post images rendered from their stored template inputs (Meta/TikTok pull these; unpublished posts only through Buna's signed links)
    api/connect/{meta,tiktok}  OAuth connect flows (signed, single-use state)
  lib/
    runtime/                capabilities (risk tiers in code) · plan-schema (Zod) · validator · policy gate · approvals · executor · duties
    agents/                 manager/ (hiring, chat, planner, actions) · copywriter · designer · concierge · scout · analyst · brief · review
    attribution/            offer economics · claims (budget-reserving) · redemption (once, atomically)
    content/                guards (prices/offers in code) · render (Satori) · review · publish · kits
    platforms/              meta (Facebook Page + Instagram) · tiktok (drafts) · audience
    analytics/              forecast (Poisson-Gamma) · funnels · lift
    learning/               Thompson sampling
    calendar/               Ethiopian calendar, fasting and holidays
    jobs/                   Postgres job queue (idempotency keys, SKIP LOCKED claims, backoff)
    telegram/               Bot API client · router (owner / staff / customer) · messages (EN/AM)
sim/                        the café simulator and its 8 scenarios
evals/                      41 eval cases, the rubric judge, the runner
tests/                      Vitest: the errors that must never happen, the goal loop end to end, units
prisma/                     schema (all tables in the design), migrations, seed, fixtures
```

**The agents choose; the code enforces.**

- The Manager writes its plan as **typed data** (`src/lib/runtime/plan-schema.ts`). The **validator** checks every capability and agent, dependencies, dates, platforms, the budget, cost floors, the never-discount list, fasting days and holdout days. An invalid plan goes back with its errors; after two failed tries Buna asks the owner.
- Every action that changes the outside world goes through **one policy gate** (`src/lib/runtime/policy.ts`). Risk tiers come from the capability (`capabilities.ts`), never from the model. Important actions (a new offer, a goal or budget change, messaging every customer, the first plan) always wait for the owner. Approvals are matched to the exact payload by hash, run once, and never after a "no" or a missed deadline.
- **Prices and offers are never written by a model.** The Copywriter writes `{price:<itemId>}`, `{offer}` and `{link}` placeholders that code fills from the menu and the approved offer, and every caption is checked again before approval and publishing.
- **Redemptions can't be lost or counted twice:** the code flips `ISSUED → REDEEMED` in one conditional update inside a transaction with the redemption insert; `codeId` and the staff message's idempotency key are unique. Claims reserve budget, so redeemed plus outstanding codes never cost more than the campaign budget.
- **Marketing messages** go through one function that re-reads consent right before sending.

## Setup

Requirements: Node 22.18+ (24 recommended), npm.

```bash
npm install
cp .env.example .env.local     # then fill in the keys below
npx prisma migrate deploy      # or: npm run db:migrate
npm run db:seed                # national calendar 2026-2028, the demo café, two eval businesses
npm run dev
```

### Accounts and keys (all free, no card)

| Variable | Where to get it |
| --- | --- |
| `DATABASE_URL`, `DIRECT_URL` | [Neon](https://console.neon.tech): new project (Frankfurt). Pooled URL for the app, direct URL for migrations. |
| `GEMINI_API_KEY` | [Google AI Studio](https://aistudio.google.com/apikey). Models: `GEMINI_MODEL=gemini-3.8-flash`, fallback `gemini-3.5-flash-lite`. |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` | @BotFather → `/newbot`. Make the bot an admin of the café's channel with "Post messages". |
| `TELEGRAM_WEBHOOK_SECRET`, `TICK_SECRET`, `BETTER_AUTH_SECRET` | Random strings: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"` |
| `TOKEN_ENCRYPTION_KEY` | 32 random bytes, base64: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google Cloud → Google Auth Platform → Clients → Web app. Redirect URI: `<APP_URL>/api/auth/callback/google` |
| `META_APP_ID`, `META_APP_SECRET` | [Meta for Developers](https://developers.facebook.com): app with Pages API + Instagram (Facebook Login), Development mode. Redirect URI: `<APP_URL>/api/connect/meta/callback` |
| `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET` | [TikTok for Developers](https://developers.tiktok.com): Login Kit + Content Posting API (Upload), scopes `user.info.basic,video.upload`. Redirect URI: `<APP_URL>/api/connect/tiktok/callback`. Verify the URL prefix `<APP_URL>/api/images/`. |
| `DEV_ALERT_CHAT_ID` | Your Telegram user id (send `/whoami` to the bot). Developer alerts go here. |
| `DEMO_OWNER_EMAILS` | Emails that sign in as the demo café's owner. |
| `TOKEN_ENCRYPTION_KEY_VERSION`, `TOKEN_ENCRYPTION_PREVIOUS_KEYS` | Optional: key rotation (Deploy step 7). Defaults to version 1. |
| `BUNA_DAILY_TOKEN_BUDGET` | Optional: model tokens per café per day before AI work waits for tomorrow (default 400,000). |
| `LOG_LEVEL` | Optional: `debug`, `info` (default), `warn` or `error` for the structured logs. |

The server checks these when it starts (`src/instrumentation.ts`): in production it refuses to start with a missing or malformed value and names each one.

### Running locally without Neon

`npx prisma dev --name buna --detach` starts a local Postgres (PGlite). Set `DATABASE_URL` to the URL it prints, `SHADOW_DATABASE_URL` to its shadow server and `DATABASE_POOL_MAX=1` (PGlite serialises transactions). For tests, start a second one and set `TEST_DATABASE_URL`.

Telegram needs an https webhook. Locally, use a tunnel (e.g. `cloudflared tunnel --url http://localhost:3000`), set `APP_URL` to it and run `npm run telegram:setup`.

## Tests, evals and the simulator

```bash
npm test                         # Vitest: never-happen errors, the goal loop end to end, units (needs TEST_DATABASE_URL)
npm run test:integration         # the eight concurrency and failure proofs on a real Postgres (embedded locally, a service in CI)
npm run check:bundle             # after a build: no server secret in the browser bundle
npm run eval                     # 41 eval cases with the scripted model (every code check)
npm run eval -- --live           # with Gemini: code checks + the rubric judge
npm run sim                      # 8 scenarios, four simulated weeks each
npm run sim -- --scenario instagram-drop --verbose
npm run sim -- --live            # the scenarios with Gemini
```

The **scripted model** (`src/lib/ai/scripted.ts`) is a deterministic stand-in for Gemini so CI runs without a key. It reads the same prompts and must pass the same validator and checks; live-model quality is measured with `--live`. CI (`.github/workflows/ci.yml`) runs typecheck, lint, tests, the build and the bundle scan, and the integration suite (after checking the migrations match the schema) on every pull request and on pushes to `dev` and `main`, and the evals and simulator on every pull request that touches prompts or agent code (plus the live evals when the `GEMINI_API_KEY` secret is set). Results are stored per prompt version and shown on the **Quality** screen.

## CI/CD

```mermaid
flowchart LR
    F[topic branch] -->|PR| D[dev]
    D -->|release PR| M[main]
    F -. every PR .-> CI
    D -. push .-> CI
    M -. push .-> CI
    CI{"CI: test · integration · evals"} -->|passes on main| CD
    subgraph CD [Deploy workflow]
      MG[migrate database] --> B[build + bundle scan] --> V[deploy to Vercel] --> S{smoke test the live site}
    end
    S -->|fails| R[automatic rollback]
```

- **Every pull request** runs CI (`.github/workflows/ci.yml`):
  - **test:** typecheck, lint, the unit and database tests, the production build, and a scan of the browser bundle for server secrets.
  - **integration:** checks that the committed migrations produce exactly the schema, then runs the concurrency and failure proofs on a real Postgres.
  - **evals:** when agent or prompt code changes, the eval suite and the eight-scenario simulator.
- **Branch protection** on `dev` and `main`: changes go in through pull requests only, `test` and `integration` must pass, nobody can force-push, and the rule applies to admins too.
- **Releases:** a pull request from `dev` to `main`. When CI passes on `main`, the Deploy workflow (`.github/workflows/deploy.yml`) runs on that exact commit:
  1. migrate the database (migrations only add, so the running version keeps working);
  2. build with Vercel and scan the bundle again;
  3. deploy to production;
  4. smoke-test the live site: `/api/health` answers, the landing page renders, `/app` asks for sign-in and `/api/tick` refuses a call without its secret. If any of them fails, it rolls back to the previous deployment.
- **One path to production:** Vercel's own Git deploys are off (`vercel.json`). The Vercel preset (Next.js), the region (Frankfurt) and the Node version (24) are set in the repo, not in a dashboard.
- **Secrets:** runtime secrets live in Vercel (encrypted, write-only), the single place they're kept. The deploy job holds only `VERCEL_TOKEN` and the project ids, in the GitHub `production` environment, and only `main` can deploy to it. It pulls the rest from Vercel, migrating with the database's direct URL. Nothing secret is in the repo, and the server refuses to start in production with a missing or malformed setting.

## Deploy (first time)

1. The database is Neon (Frankfurt), installed through the Vercel Marketplace (`vercel integration add neon --meta region=fra1 -e production`). It sets `DATABASE_URL` (pooled, for the app) and `DATABASE_URL_UNPOOLED` (direct, for migrations) in the project. The generated secrets (`BETTER_AUTH_SECRET`, `TICK_SECRET`, `TELEGRAM_WEBHOOK_SECRET`, `TOKEN_ENCRYPTION_KEY`) and `APP_URL` are set too.
2. Add the service keys in Vercel (`vercel env add NAME production --sensitive`, or the dashboard): `GEMINI_API_KEY`, `TELEGRAM_BOT_TOKEN` and `TELEGRAM_BOT_USERNAME`, `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, `DEV_ALERT_CHAT_ID`, `DEMO_OWNER_EMAILS`. In the GitHub `production` environment, add the secret `VERCEL_TOKEN` (Vercel → Account → Tokens). The deploy job reads everything else from Vercel.
3. Merge the release pull request from `dev` into `main`. The Deploy workflow migrates, deploys and smoke-tests. Then seed the demo café once: `DATABASE_URL=<direct url> npm run db:seed`.
4. The bot sets itself up: on its first run the tick registers the Telegram webhook with the server's own secret token, plus the command menu, and checks it every 6 hours. `npm run telegram:setup` does the same by hand, if you have the values locally.
5. cron-job.org: every 5 minutes, `GET https://buna.justsee.me/api/tick` with the header `Authorization: Bearer <TICK_SECRET>` and a 60 s timeout.
6. Add the production redirect URIs to Google (`/api/auth/callback/google`), Meta and TikTok.
7. Point an uptime monitor at `GET /api/health`. With `Authorization: Bearer <TICK_SECRET>` it also returns the checks, job metrics and SLOs. Developer alerts go to `DEV_ALERT_CHAT_ID` on Telegram.

Operations:
- **Roll back:** `vercel rollback`, or promote an earlier deployment in the Vercel dashboard. The Deploy workflow does this by itself when the smoke test fails.
- **Rotate the token encryption key:** set the new `TOKEN_ENCRYPTION_KEY` and `TOKEN_ENCRYPTION_KEY_VERSION`, move the old key to `TOKEN_ENCRYPTION_PREVIOUS_KEYS` (`1:<base64>`), then run `npm run tokens:rotate`.
- **Fill the demo café with a simulated month:** `npm run demo:month`. It resets the demo café to its seed, then plays the steady scenario into it (labelled as simulated in the video). It refuses a non-local database unless you pass `--yes`. On a deployed database, follow it with `npm run demo:freeze -- --yes`. That unlinks the simulator's fake Telegram ids and takes the café out of the scheduler's daily duties, so the live bot never messages them; the month's data stays for the dashboard. Linking a real owner Telegram from Setup puts the café back on the scheduler.
- **Put a locally played month on the deployed database:** a month plays in minutes on a local database but takes hours over a slow link, so play it locally (and use the Telegram sandbox if you like), then copy it: `SOURCE_DATABASE_URL=<local> TARGET_DATABASE_URL=<deployed, direct> npx tsx scripts/copy-business.ts demo-cafe --yes`, then `DATABASE_URL=<deployed, direct> npm run demo:freeze -- --yes`. The copy replaces the café in one transaction: if anything fails, the old one stays. The live demo was filled this way.

## Branches

One branch per topic, each built on the one before. Open the pull requests into `dev` in this order: `feat/design-system`, `feat/landing-redesign`, `feat/hiring-flow-ui`, `feat/dashboard-redesign`, `fix/idempotency`, `fix/money-and-time`, `feat/security-hardening`, `fix/llm-safety`, `fix/outside-apis`, `feat/observability`, `fix/data-privacy`, `fix/deterministic-sampling`, `docs/hardening-audit`, `fix/approval-supersede-race`, `ci/delivery-pipeline`. `test` and `integration` are required checks on `dev` and `main`. Merge with merge commits (not squash), so each branch in the stack keeps its history.

## Privacy

Customers' data: Telegram id, first name, language, optional birth month, visits and marketing consent. Offers go only to customers who tapped "Yes, send me offers"; `/stop` withdraws consent, `/mydata` sends everything stored (a summary and a JSON file), `/delete` deletes it and keeps only anonymous totals. Meta and TikTok tokens are encrypted at rest (AES-256-GCM). See DESIGN.md "Privacy and compliance".
