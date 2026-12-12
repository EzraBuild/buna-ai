import Link from "next/link";
import { ArrowRight, BarChart3, Briefcase, Compass, MessagesSquare, Palette, PenLine, ShieldCheck, Ticket } from "lucide-react";
import { BeanMark, Logo, Steam } from "@/components/brand";
import { env } from "@/lib/env";

const HIRE = "/auth/sign-in?redirectTo=/app/hire";

const hiring = [
  { n: 1, title: "The job", body: "You say what you want, in your own words, in Telegram or here." },
  { n: 2, title: "The why", body: "Buna asks why it matters and what's off limits, like a good new hire." },
  { n: 3, title: "The measure", body: "Target, deadline and discount budget, agreed with you.", owner: true },
  { n: 4, title: "The baseline", body: "Buna reads your accounts and numbers, and pushes back on a target it can't reach." },
];
const loop = [
  { n: 5, title: "The plan", body: "The Manager writes its own plan. You approve it once.", owner: true },
  { n: 6, title: "The work", body: "Five specialists post, design, answer and measure." },
  { n: 7, title: "Track", body: "Every day: progress, and how likely the goal is." },
  { n: 8, title: "Replan", body: "Behind? Buna changes the plan and tells you why." },
];

const team = [
  { icon: Briefcase, name: "Manager", body: "Owns the goal: the hiring chat, the plan, replanning, reviewing the work and the daily brief. The one you talk to." },
  { icon: Compass, name: "Scout", body: "Spots what should change the plan: Ethiopian holidays and fasting days, the weather, competitors' channels." },
  { icon: PenLine, name: "Copywriter", body: "Writes each platform's version in English or Amharic, and TikTok filming briefs. Never writes a price." },
  { icon: Palette, name: "Designer", body: "Turns a post into branded images in each platform's size, with exact prices in Ethiopic or Latin script." },
  { icon: MessagesSquare, name: "Concierge", body: "Answers customers from your real menu and hours, takes bookings, and hands over when it isn't sure." },
  { icon: BarChart3, name: "Analyst", body: "Counts redeemed codes, forecasts the goal, and learns what works: which platform, which time, which offer." },
];

function TelegramMessage({ children, buttons, time }: { children: string; buttons?: string[]; time: string }) {
  return (
    <div className="max-w-[92%] rounded-2xl rounded-tl-sm bg-white px-3 py-2 text-[12.5px] leading-snug text-espresso shadow-sm">
      <p className="whitespace-pre-wrap">{children}</p>
      {buttons && (
        <div className="mt-2 grid grid-cols-3 gap-1">
          {buttons.map((b) => (
            <span key={b} className="rounded-lg bg-crema/80 py-1 text-center text-[11px] font-medium text-roast">
              {b}
            </span>
          ))}
        </div>
      )}
      <div className="mt-1 text-right text-[10px] text-muted-foreground">{time}</div>
    </div>
  );
}

function Step({ n, title, body, owner }: { n: number; title: string; body: string; owner?: boolean }) {
  return (
    <li className={`relative rounded-2xl border p-4 ${owner ? "border-roast/40 bg-crema/70" : "border-border bg-card"}`}>
      <div className="flex items-center gap-2">
        <span className="grid size-6 place-items-center rounded-full bg-roast text-xs font-semibold text-cream">{n}</span>
        <span className="font-semibold">{title}</span>
        {owner && <span className="ml-auto rounded-full bg-cherry/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-cherry">your OK</span>}
      </div>
      <p className="mt-2 text-sm text-muted-foreground">{body}</p>
    </li>
  );
}

export default function Home() {
  const bot = process.env.TELEGRAM_SANDBOX === "1" ? undefined : env().TELEGRAM_BOT_USERNAME?.replace(/^@/, "");
  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-card focus:px-3 focus:py-2">
        Skip to content
      </a>
      <header className="sticky top-0 z-30 border-b border-border/60 bg-background/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
          <Logo />
          <nav className="flex items-center gap-1 text-sm" aria-label="Main">
            <a href="#how" className="hidden rounded-lg px-3 py-2 text-espresso/80 hover:bg-secondary sm:inline">How it works</a>
            <a href="#team" className="hidden rounded-lg px-3 py-2 text-espresso/80 hover:bg-secondary sm:inline">The team</a>
            <a href="#proof" className="hidden rounded-lg px-3 py-2 text-espresso/80 hover:bg-secondary md:inline">Counting customers</a>
            <Link href="/auth/sign-in" className="rounded-lg px-3 py-2 font-medium text-espresso hover:bg-secondary">Sign in</Link>
            <Link href={HIRE} className="ml-1 rounded-xl bg-cherry px-4 py-2 font-semibold text-white shadow-sm transition hover:bg-cherry-dark">Hire Buna</Link>
          </nav>
        </div>
      </header>

      <main id="main">
        <section className="relative overflow-hidden">
          <div className="grain pointer-events-none absolute inset-0 opacity-50" aria-hidden />
          <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-5 py-14 md:grid-cols-[1.15fr_1fr] md:py-20">
            <div className="animate-rise">
              <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-latte/60 bg-card px-3 py-1 text-xs text-mocha">
                <span lang="am" className="font-semibold">ቡና</span> means coffee in Amharic
              </p>
              <h1 className="text-[2.6rem] leading-[1.05] text-espresso sm:text-6xl">A marketing employee for your café that answers for results.</h1>
              <p className="mt-5 max-w-xl text-lg text-espresso/80">
                Hire Buna with a goal, like <em>&ldquo;more people on weekday afternoons&rdquo;</em>. It agrees how success is measured, plans the work, posts on Facebook, Instagram, TikTok and Telegram, answers your customers, and counts every customer it brings in, at your counter.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link href={HIRE} className="inline-flex items-center gap-2 rounded-xl bg-cherry px-5 py-3 text-base font-semibold text-white shadow-sm transition hover:bg-cherry-dark">
                  Hire Buna <ArrowRight className="size-4" aria-hidden />
                </Link>
                <Link href="/auth/sign-in?redirectTo=/welcome" className="rounded-xl border border-input bg-card px-5 py-3 text-base font-medium text-espresso transition hover:bg-secondary">
                  See the demo café
                </Link>
              </div>
              <p className="mt-4 text-sm text-muted-foreground">Under 15 minutes a week of your time. It asks only about what matters, like a new discount.</p>
            </div>

            <div className="relative mx-auto w-full max-w-sm animate-rise [animation-delay:120ms]">
              <Steam className="absolute -top-14 left-10 text-latte" />
              <div className="rounded-[2.2rem] border-[7px] border-espresso bg-[#e9dfd2] shadow-xl">
                <div className="flex items-center gap-2 rounded-t-[1.7rem] bg-roast px-4 py-3 text-cream">
                  <BeanMark className="size-7 rounded-full bg-crema p-0.5" title="" />
                  <div>
                    <div className="text-sm font-semibold">Buna</div>
                    <div className="text-[11px] text-crema/80">your marketing employee</div>
                  </div>
                </div>
                <div className="space-y-2 p-3">
                  <TelegramMessage time="19:00">{"Buna · Tuesday brief\nGoal: 150 extra afternoon customers by Jan 31\nSo far: 41 of 150 · 62% likely (at risk)\n\nToday: 3 posts out, 12 codes claimed, 9 redeemed.\nTomorrow: fasting-menu post at 8 am, macchiato offer 3–5 pm.\nChanged: Thursday's offer moves from Instagram to TikTok,\nbecause Instagram claims aren't turning into visits.\n\nNeeds you: nothing today."}</TelegramMessage>
                  <TelegramMessage time="19:02" buttons={["Approve", "Change", "No"]}>{"Buna needs your OK\nNew offer: free sambusa with any two drinks, Friday 3–5 pm\nWhy: Friday afternoons are furthest behind the goal.\nCost: up to 600 birr of your 4,000 birr budget (1,850 left)\n\nIf you don't answer by Friday 10 am, I won't run it."}</TelegramMessage>
                </div>
              </div>
              <p className="mt-3 text-center text-xs text-muted-foreground">The owner runs Buna from Telegram. Example numbers.</p>
            </div>
          </div>
        </section>

        <section id="how" className="scroll-mt-20 border-y border-border/60 bg-card/50">
          <div className="mx-auto max-w-6xl px-5 py-16">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-mocha">How Buna owns a goal</p>
            <h2 className="mt-2 max-w-2xl text-4xl text-espresso">Briefed like a new hire. Measured like one, too.</h2>
            <div className="mt-10 grid gap-8 lg:grid-cols-[1fr_1.3fr]">
              <div>
                <h3 className="mb-3 font-sans text-sm font-semibold tracking-normal text-mocha">Hiring: once per goal</h3>
                <ol className="grid gap-3">
                  {hiring.map((s) => (
                    <Step key={s.n} {...s} />
                  ))}
                </ol>
              </div>
              <div>
                <h3 className="mb-3 font-sans text-sm font-semibold tracking-normal text-mocha">The loop: every day until the deadline</h3>
                <ol className="grid gap-3 sm:grid-cols-2">
                  {loop.map((s) => (
                    <Step key={s.n} {...s} />
                  ))}
                </ol>
                <div className="mt-3 flex items-center gap-3 rounded-2xl border border-dashed border-latte bg-cream p-4 text-sm">
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-cherry text-xs font-semibold text-white">9</span>
                  <p>
                    <span className="font-semibold">The review.</span> At the deadline: the result against the measure, what worked, and the next goal, proposed for you to approve.
                  </p>
                </div>
                <p className="mt-4 text-sm text-muted-foreground">On track? Buna keeps working. Behind at a checkpoint? It replans, with the reason, and never more than once a day.</p>
              </div>
            </div>
          </div>
        </section>

        <section id="team" className="scroll-mt-20">
          <div className="mx-auto max-w-6xl px-5 py-16">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-mocha">The agent team</p>
            <h2 className="mt-2 max-w-2xl text-4xl text-espresso">One Manager, five specialists. Code checks every step.</h2>
            <p className="mt-3 max-w-2xl text-muted-foreground">The agents choose what to do. Plain code checks the plan, the budget, the prices and your consent rules before anything reaches the outside world.</p>
            <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {team.map((a, i) => (
                <li key={a.name} className={`rounded-2xl border p-5 ${i === 0 ? "border-roast bg-roast text-cream" : "border-border bg-card"}`}>
                  <a.icon className={`size-6 ${i === 0 ? "text-crema" : "text-mocha"}`} aria-hidden />
                  <h3 className={`mt-3 text-xl ${i === 0 ? "text-cream" : "text-espresso"}`}>{a.name}</h3>
                  <p className={`mt-1.5 text-sm ${i === 0 ? "text-crema/85" : "text-muted-foreground"}`}>{a.body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="proof" className="scroll-mt-20 bg-espresso text-cream">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-16 md:grid-cols-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-latte">Every customer, counted</p>
              <h2 className="mt-2 text-4xl text-cream">Owners pay for customers, not likes.</h2>
              <ol className="mt-6 space-y-4">
                {[
                  ["A tracked link on every platform", "Each offer gets its own link per platform, so Facebook, Instagram, TikTok and Telegram are compared fairly."],
                  ["A one-time code in Telegram", "The customer taps the link and the café's bot gives them a short code. One per person per offer."],
                  ["One tap at the counter", "Staff send the code to the bot. It works once, only in the offer window, and only for staff you added."],
                ].map(([t, b], i) => (
                  <li key={t} className="flex gap-3">
                    <Ticket className="mt-0.5 size-5 shrink-0 text-latte" aria-hidden />
                    <div>
                      <div className="font-semibold">
                        {i + 1}. {t}
                      </div>
                      <p className="text-sm text-crema/75">{b}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
            <div className="grid content-center gap-4">
              <div className="rounded-2xl bg-white/5 p-5 ring-1 ring-white/10">
                <p className="text-xs text-latte">What the customer gets</p>
                <p className="mt-2 whitespace-pre-wrap font-mono text-sm">{"Your code: K7Q-42\n2-for-1 macchiato at Demo Café, today 3–5 pm\nShow this at the counter. It works once, until 5 pm."}</p>
              </div>
              <div className="rounded-2xl bg-white/5 p-5 ring-1 ring-white/10">
                <p className="text-xs text-latte">In Amharic, too</p>
                <p lang="am" className="mt-2 text-sm">ኮድዎ፦ K7Q-42 · ማኪያቶ 2 በ1 · ይህን ቆጣሪው ላይ ያሳዩ። አንድ ጊዜ ብቻ ይሠራል።</p>
              </div>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-16">
          <div className="grid gap-10 md:grid-cols-[1fr_1.2fr]">
            <div>
              <ShieldCheck className="size-8 text-roast" aria-hidden />
              <h2 className="mt-3 text-4xl text-espresso">You stay in charge of what matters.</h2>
              <p className="mt-3 text-muted-foreground">Every action has a risk tier, set in code, never by the model. A plan can&apos;t make a new discount look routine.</p>
            </div>
            <div className="overflow-hidden rounded-2xl border border-border">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Approval tiers</caption>
                <thead className="bg-secondary/70 text-xs text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-4 py-2 font-medium">Tier</th>
                    <th scope="col" className="px-4 py-2 font-medium">Examples</th>
                    <th scope="col" className="px-4 py-2 font-medium">Who decides</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-card">
                  <tr>
                    <td className="px-4 py-3 font-semibold">Routine</td>
                    <td className="px-4 py-3 text-muted-foreground">A post in the approved plan, a menu question, a loyalty stamp</td>
                    <td className="px-4 py-3">Buna acts and logs it</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-semibold">Notable</td>
                    <td className="px-4 py-3 text-muted-foreground">Changing the post mix or timing, a plan change within budget</td>
                    <td className="px-4 py-3">Buna acts and reports it (asks first at level 1)</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-semibold text-cherry">Important</td>
                    <td className="px-4 py-3 text-muted-foreground">A new offer, a goal or budget change, messaging every customer</td>
                    <td className="px-4 py-3 font-medium">Always you</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section className="border-t border-border/60 bg-card/50">
          <div className="mx-auto grid max-w-6xl gap-6 px-5 py-14 sm:grid-cols-3">
            <div>
              <h3 className="font-sans text-base font-semibold tracking-normal">Ethiopian calendar built in</h3>
              <p className="mt-1.5 text-sm text-muted-foreground">Fasting Wednesdays and Fridays, Abiy Tsom, Genna, Timket, Meskel and Eid. A fasting-day post never promotes meat or dairy.</p>
            </div>
            <div>
              <h3 className="font-sans text-base font-semibold tracking-normal">Amharic, properly</h3>
              <p className="mt-1.5 text-sm text-muted-foreground">
                Posts, images and replies in Ethiopic script, and it understands Ethiopian clock time: <span lang="am">“ከ8 እስከ 11 ሰዓት”</span> is 2 to 5 pm.
              </p>
            </div>
            <div>
              <h3 className="font-sans text-base font-semibold tracking-normal">Telegram first</h3>
              <p className="mt-1.5 text-sm text-muted-foreground">You approve and get your brief in Telegram. Customers claim offers and ask questions in the café&apos;s bot.</p>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-16 text-center">
          <h2 className="text-4xl text-espresso">Your afternoons, filled. Your numbers, honest.</h2>
          <p className="mx-auto mt-3 max-w-xl text-muted-foreground">Start with a five-minute brief. Buna writes the plan; you approve it once.</p>
          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <Link href={HIRE} className="inline-flex items-center gap-2 rounded-xl bg-cherry px-6 py-3 text-base font-semibold text-white hover:bg-cherry-dark">
              Hire Buna <ArrowRight className="size-4" aria-hidden />
            </Link>
            {bot && (
              <a href={`https://t.me/${bot}`} className="rounded-xl border border-input bg-card px-6 py-3 text-base font-medium hover:bg-secondary">
                Talk to the bot
              </a>
            )}
          </div>
        </section>
      </main>

      <footer className="border-t border-border/60">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-6 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-2">
            <BeanMark className="size-4" title="" /> Buna · built for the Brain³ Level 1 assignment
          </span>
          <span lang="am">ለአዲስ አበባ ካፌዎች የማርኬቲንግ ሠራተኛ</span>
        </div>
      </footer>
    </div>
  );
}
