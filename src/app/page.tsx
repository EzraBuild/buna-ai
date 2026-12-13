import Link from "next/link";
import { ArrowRight, ArrowUpRight, BarChart3, Briefcase, Check, CloudSun, Compass, Cpu, MessagesSquare, Palette, PenLine, Plus } from "lucide-react";
import { Logo } from "@/components/brand";
import { Marks, SectionHead, TwoTone } from "@/components/base";
import InkOrbitFeatures from "@/components/ui/ink-orbit-features";
import { ThemeToggle } from "@/components/theme";
import { PlatformGlyph } from "@/components/platform-glyph";
import { CafeScene } from "@/components/landing/cafe-scene";
import { LoopStepper } from "@/components/landing/loop-stepper";
import { ProductDashboard } from "@/components/landing/product-dashboard";
import { TabsNav } from "@/components/landing/tabs-nav";
import { SECTIONS } from "@/components/landing/sections";
import { Bar, Because, Bubble, Chip, CodeChip, Diff, Flow, MiniBars, PlatformRow } from "@/components/landing/snippets";

const HIRE = "/auth/sign-in?redirectTo=/app/hire";
const TOTAL = SECTIONS.length;

const features: { title: string; body: string; ui: React.ReactNode }[] = [
  { title: "Hired with a goal.", body: "Not a list of tasks. You say what you want and agree how it's measured.", ui: <Chip className="text-foreground">150 afternoon customers by Jan 31</Chip> },
  { title: "Writes its own plan.", body: "Typed plans that code checks for budget, prices, timing and your rules before anything runs.", ui: <Flow steps={["plan v3", "validated", "running"]} active={2} /> },
  { title: "Four platforms, one goal.", body: "Each platform gets its own version and its own tracked link, so they're compared fairly.", ui: <PlatformRow done={["TELEGRAM", "FACEBOOK", "INSTAGRAM"]} /> },
  { title: "Exact prices, every time.", body: "The model never writes a price. Code fills it in from your menu.", ui: <span className="font-mono text-[11px] text-muted-foreground">{"{price:macchiato}"} <span className="text-dim">→</span> <span className="text-foreground">60 birr</span></span> },
  { title: "A code for each customer.", body: "Customers claim a one-time code in your bot. Staff send it back at the counter.", ui: <CodeChip /> },
  { title: "You approve what matters.", body: "New offers, budget changes and messages to every customer always wait for you.", ui: <Flow steps={["draft", "you approve", "posted"]} active={1} /> },
  { title: "Replans when behind.", body: "Below 70% likely at a checkpoint, the Manager changes the plan and tells you why.", ui: <Bar value={62} max={100} marker={70} label={<><span>62% likely</span><span>replan line</span></>} /> },
  { title: "Amharic and the Ethiopian clock.", body: "Posts and replies in Ethiopic script. It knows 8 to 11 o'clock is 2 to 5 pm.", ui: <span lang="am" className="font-mono text-[11px] text-muted-foreground">ከ8 እስከ 11 ሰዓት <span className="text-dim">=</span> <span className="text-foreground">2–5 pm</span></span> },
  { title: "A daily brief at 7 pm.", body: "Progress, what ran, what changed and why, and anything that needs you. In Telegram.", ui: <span className="font-mono text-[11px] text-muted-foreground"><span className="text-foreground">Buna · Tuesday brief</span> · 41 of 150 · 62%</span> },
];

const team: { icon: typeof Briefcase; name: string; role: string; ui: React.ReactNode; lead?: boolean }[] = [
  {
    icon: Briefcase,
    name: "Manager",
    role: "Owns the goal: the hiring chat, the plan, replanning, reviewing the work and the daily brief. The one you talk to.",
    lead: true,
    ui: <Diff lines={[{ sign: "-", text: "Thu offer · Instagram" }, { sign: "+", text: "Thu offer · TikTok" }]} />,
  },
  {
    icon: Compass,
    name: "Scout",
    role: "Spots what should change the plan: holidays and fasting days, the weather, competitors' channels.",
    ui: (
      <div className="space-y-1.5 font-mono text-[11px] text-muted-foreground">
        <div><span className="text-foreground">Timket</span> · Tue Jan 19 · holiday post</div>
        <div><span className="text-foreground">Rain</span> · Thu 3 pm · indoor post</div>
      </div>
    ),
  },
  {
    icon: PenLine,
    name: "Copywriter",
    role: "Writes each platform's version in English or Amharic, and TikTok filming briefs. Never writes a price.",
    ui: <p className="border border-line bg-background p-2.5 font-mono text-[11px] text-muted-foreground">Slow afternoon? 2-for-1 macchiato, 3–5 pm. <span className="text-foreground">{"{offer}"}</span> <span className="text-foreground">{"{link}"}</span></p>,
  },
  {
    icon: Palette,
    name: "Designer",
    role: "Turns a post into branded images in each platform's size, with exact prices in Ethiopic or Latin script.",
    ui: (
      <div className="flex items-end gap-2">
        <div className="grid aspect-[4/5] w-16 content-center border border-line-strong bg-background p-1.5 text-center">
          <div lang="am" className="text-[11px] leading-tight">ማኪያቶ 2 በ1</div>
          <div lang="am" className="mt-0.5 font-mono text-[9px] text-dim">60 ብር</div>
        </div>
        <div className="grid aspect-[9/16] w-9 content-center border border-line bg-background text-center font-mono text-[7px] text-dim">9:16</div>
        <span className="font-mono text-[10px] text-dim">1080×1350 · 1080×1920</span>
      </div>
    ),
  },
  {
    icon: MessagesSquare,
    name: "Concierge",
    role: "Answers customers from your real menu and hours, takes bookings, and hands over when it isn't sure.",
    ui: (
      <div className="space-y-1.5">
        <Bubble from="owner">Do you have fasting food today?</Bubble>
        <Bubble>Yes: shiro 220 birr and beyaynetu 280 birr, until 9 pm.</Bubble>
      </div>
    ),
  },
  {
    icon: BarChart3,
    name: "Analyst",
    role: "Counts redeemed codes, forecasts the goal, and learns what works: which platform, which time, which offer.",
    ui: (
      <MiniBars
        rows={[
          { name: "TikTok", value: 4, label: "4.0×", platform: "TIKTOK" },
          { name: "Telegram", value: 1, label: "1.0×", platform: "TELEGRAM" },
          { name: "Instagram", value: 0.6, label: "0.6×", platform: "INSTAGRAM" },
        ]}
      />
    ),
  },
];

const faqs: [string, string][] = [
  ["Does Buna post or spend anything on its own?", "Routine posts in the plan you approved go out on time. Anything important, like a new offer, a budget change or a message to every customer, always waits for your OK in Telegram. If you don't answer by the deadline in the message, it doesn't run."],
  ["How does it know a customer actually came in?", "Every offer gives each customer a one-time code in the café's Telegram bot. Staff send the code to the bot at the counter. It works once, only in the offer window, and only for staff you added. That redeemed code is the customer Buna counts."],
  ["Can it get a price or an offer wrong?", "Prices are filled in by code from your menu, never written by the model, and offers can only be the ones you approved. Both are checked again before anything is published, and each of these has a test."],
  ["Which platforms does it use?", "Telegram first: your brief, your approvals and customers' codes. It also posts to a Facebook Page and Instagram, and sends TikTok videos to your drafts for you to add a sound and publish."],
  ["Does it speak Amharic?", "Yes. Posts, images and replies in Ethiopic script, with the Ethiopian calendar, fasting days and the Ethiopian clock built in."],
  ["What happens if the goal falls out of reach?", "Buna replans at checkpoints. If it still looks out of reach after two checkpoints under 20%, it stops adding offers and tells you plainly, with options: move the deadline, lower the target or raise the budget."],
  ["What data does it keep about customers?", "Only what the offers need: their Telegram id, first name, language and the codes they claimed. Customers can see their data with /mydata and delete it with /delete. Marketing messages go only to customers who opted in."],
];

function Feature({ n, title, body, ui }: { n: number; title: string; body: string; ui: React.ReactNode }) {
  return (
    <li className="relative flex min-h-56 flex-col bg-background p-5 sm:[&:nth-of-type(odd):last-of-type]:col-span-2 2xl:[&:nth-of-type(odd):last-of-type]:col-span-1">
      <span className="font-mono text-[11px] text-dim">{String(n).padStart(2, "0")}</span>
      <h3 className="mt-3 text-[15px] font-medium tracking-tight">{title}</h3>
      <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted-foreground">{body}</p>
      <div className="mt-auto pt-5">{ui}</div>
    </li>
  );
}

function Trust() {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-muted-foreground">
      {["You approve every new offer", "Every customer counted", "Free to try"].map((t) => (
        <li key={t} className="inline-flex items-center gap-1.5">
          <Check className="size-3 text-good" aria-hidden />
          {t}
        </li>
      ))}
    </ul>
  );
}

export default function Home() {
  return (
    <div className="min-h-screen xl:grid xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] 2xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:bg-card focus:px-3 focus:py-2">
        Skip to content
      </a>

      {/* Left: the sticky brand panel */}
      <aside className="relative flex flex-col border-line xl:sticky xl:top-0 xl:h-screen xl:border-r">
        <div className="grid-lines pointer-events-none absolute inset-0 opacity-40 [mask-image:radial-gradient(ellipse_at_40%_35%,black,transparent_70%)]" aria-hidden />
        <header className="relative flex h-11 items-center justify-between border-b border-line px-5 xl:border-b-0 xl:px-6">
          <Logo />
          <div className="flex items-center gap-1 xl:hidden">
            <ThemeToggle />
            <Link href="/auth/sign-in" className="ml-1 font-mono text-[11px] uppercase tracking-wider text-muted-foreground hover:text-foreground">
              Sign in
            </Link>
          </div>
        </header>
        <div className="relative flex flex-1 flex-col justify-center px-5 pb-6 xl:min-h-0 xl:px-6 2xl:px-8">
          <CafeScene className="mx-auto w-full max-w-[560px] xl:max-h-[48vh] [&_svg]:xl:max-h-[40vh]" />
        </div>
        <div className="relative px-5 pb-6 xl:px-6 2xl:px-8">
          <Link href="#how" className="mb-5 inline-flex h-7 items-center gap-2 border border-line-strong pr-2 text-[12px] text-muted-foreground transition-colors hover:text-foreground">
            <span className="flex h-full items-center gap-1 bg-foreground px-1.5 font-mono text-[10px] uppercase tracking-wider text-background">
              <span className="size-1 bg-crema" aria-hidden /> new
            </span>
            Amharic posts and the Ethiopian clock <span className="text-dim">|</span> <span className="text-foreground">How</span> <ArrowRight className="size-3" aria-hidden />
          </Link>
          <h1 className="text-[2.4rem] leading-[1.05] font-medium tracking-[-0.035em] text-balance sm:text-5xl xl:text-[3.25rem]">
            Give Buna a goal.
            <span className="block text-dim">Get customers through the door.</span>
          </h1>
          <p className="mt-4 max-w-md text-[15px] leading-relaxed text-muted-foreground">
            An AI marketing employee for Addis cafés. It agrees how success is measured, plans the work, posts on Facebook, Instagram, TikTok and Telegram, and counts every customer at your counter.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <Link href={HIRE} className="inline-flex h-10 items-center gap-2 bg-crema px-5 text-sm font-medium text-crema-foreground transition-colors hover:bg-crema/85">
              Hire Buna <ArrowRight className="size-4" aria-hidden />
            </Link>
            <Link href="/auth/sign-in" className="relative inline-flex h-10 items-center border border-line-strong px-5 text-sm transition-colors hover:bg-accent">
              Sign in
              <Plus className="absolute -right-[5px] -top-[5px] size-[9px] text-dim" aria-hidden />
            </Link>
          </div>
          <div className="mt-4">
            <Trust />
          </div>
        </div>
        <footer className="relative hidden h-11 items-center justify-between border-t border-line px-6 font-mono text-[11px] text-dim xl:flex 2xl:px-8">
          <span>
            <span lang="am">ቡና</span> · Addis Ababa
          </span>
          <ThemeToggle />
        </footer>
      </aside>

      {/* Right: the scrolling pane */}
      <div className="min-w-0">
        <TabsNav />
        <main id="main" className="px-5 pb-10 sm:px-8 xl:px-12 2xl:px-16">
          {/* 01 */}
          <section id="what" aria-labelledby="what-h" className="scroll-mt-14 pt-10">
            <SectionHead id="what-h" title="What it does" index={1} total={TOTAL} />
            <p className="mt-6 max-w-3xl text-[15px] leading-relaxed text-muted-foreground">
              You tell Buna what you want, like <span className="text-foreground">more people on weekday afternoons</span>. It agrees <span className="text-foreground">how success is measured</span>, writes its own plan and runs it across <span className="text-foreground">Facebook, Instagram, TikTok and Telegram</span>. Every offer comes with <span className="text-foreground">a one-time code</span>, so each customer is counted at your counter. Anything important waits for your OK in Telegram.
            </p>
            <div className="mt-8 flex items-center gap-3">
              <span className="font-mono text-[11px] text-crema">01</span>
              <h3 className="text-[14px] font-medium">See it work</h3>
              <span className="h-px flex-1 bg-line" aria-hidden />
            </div>
            <InkOrbitFeatures className="mt-6" />

            <div className="mt-12 flex items-center gap-3">
              <span className="font-mono text-[11px] text-crema">02</span>
              <h3 className="text-[14px] font-medium">What you see every day</h3>
              <span className="h-px flex-1 bg-line" aria-hidden />
            </div>
            <div className="relative mt-6">
              <Marks />
              <ProductDashboard />
            </div>

            <div className="mt-8 flex items-center gap-4">
              <span className="h-px flex-1 bg-line" aria-hidden />
              <span className="label-mono">Works with</span>
            </div>
            <ul className="mt-3 grid grid-cols-2 border-l border-t border-line sm:grid-cols-3 xl:grid-cols-6">
              {(
                [
                  ["TELEGRAM", "Telegram", "brief, approvals, codes"],
                  ["FACEBOOK", "Facebook", "Page posts"],
                  ["INSTAGRAM", "Instagram", "posts"],
                  ["TIKTOK", "TikTok", "drafts to your inbox"],
                  ["gemini", "Gemini", "writes and plans"],
                  ["meteo", "Open-Meteo", "the weather"],
                ] as const
              ).map(([k, name, what]) => (
                <li key={k} className="flex items-center gap-2.5 border-b border-r border-line px-3 py-3">
                  {k === "gemini" ? <Cpu className="size-4 text-muted-foreground" aria-hidden /> : k === "meteo" ? <CloudSun className="size-4 text-muted-foreground" aria-hidden /> : <PlatformGlyph platform={k} className="size-4 text-muted-foreground" />}
                  <span className="min-w-0">
                    <span className="block text-[13px]">{name}</span>
                    <span className="block truncate font-mono text-[10px] text-dim">{what}</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-2 font-mono text-[10px] text-dim">Names belong to their owners. Buna is not affiliated with them.</p>

            <ul className="relative mt-10 grid gap-px border border-line bg-line sm:grid-cols-2 2xl:grid-cols-3">
              <Marks />
              {features.map((f, i) => (
                <Feature key={f.title} n={i + 1} {...f} />
              ))}
            </ul>
          </section>

          {/* 02 */}
          <section id="how" aria-labelledby="how-h" className="scroll-mt-14 pt-20">
            <SectionHead id="how-h" title="How it works" index={2} total={TOTAL} />
            <TwoTone lead="Briefed like a new hire." rest="Measured like one, too." className="mt-6 max-w-2xl text-3xl leading-tight font-medium sm:text-4xl" />
            <p className="mt-4 max-w-3xl text-[15px] leading-relaxed text-muted-foreground">
              Four hiring steps happen once per goal. Then the loop runs every day until the deadline: <span className="text-foreground">plan, work, track, replan</span>. At the deadline, Buna reviews the result with you. Pick a step to see what you&apos;d see.
            </p>
            <div className="mt-8">
              <LoopStepper />
            </div>
          </section>

          {/* 03 */}
          <section id="team" aria-labelledby="team-h" className="scroll-mt-14 pt-20">
            <SectionHead id="team-h" title="The team" index={3} total={TOTAL} />
            <TwoTone lead="One Manager, five specialists." rest="Code checks every step." className="mt-6 max-w-2xl text-3xl leading-tight font-medium sm:text-4xl" />
            <p className="mt-4 max-w-3xl text-[15px] leading-relaxed text-muted-foreground">The agents choose what to do. Plain code checks the plan, the budget, the prices and your customers&apos; consent before anything reaches the outside world.</p>
            <ul className="relative mt-8 grid gap-px border border-line bg-line md:grid-cols-2 2xl:grid-cols-3">
              <Marks />
              {team.map((a) => (
                <li key={a.name} className="flex min-h-64 flex-col bg-background p-5">
                  <div className="flex items-center gap-2">
                    <a.icon className="size-4 text-muted-foreground" aria-hidden />
                    <h3 className="text-[15px] font-medium tracking-tight">{a.name}</h3>
                    {a.lead && <span className="ml-auto font-mono text-[10px] uppercase tracking-wider text-crema">leads</span>}
                  </div>
                  <p className="mt-2 text-[13.5px] leading-relaxed text-muted-foreground">{a.role}</p>
                  <div className="mt-auto pt-5">{a.ui}</div>
                </li>
              ))}
            </ul>
          </section>

          {/* 04 */}
          <section id="guardrails" aria-labelledby="guard-h" className="scroll-mt-14 pt-20">
            <SectionHead id="guard-h" title="Guardrails" index={4} total={TOTAL} />
            <p className="mt-6 max-w-3xl text-[15px] leading-relaxed text-muted-foreground">
              Every action that changes the outside world goes through <span className="text-foreground">the policy gate</span>. Its risk tier is set in code, never by the model, so a plan can&apos;t make a new discount look routine.
            </p>

            <div className="mt-8 border border-line">
              <div className="grid items-stretch md:grid-cols-[minmax(0,1fr)_auto_minmax(0,2fr)]">
                <div className="border-b border-line p-4 md:border-b-0 md:border-r">
                  <div className="label-mono">An agent proposes</div>
                  <div className="mt-3 space-y-1.5 font-mono text-[11.5px]">
                    <div>create_offer · 2-for-1 tea</div>
                    <div className="text-muted-foreground">publish_post · Thu 12:00</div>
                    <div className="text-muted-foreground">activate_plan · v3</div>
                  </div>
                </div>
                <div className="grid place-items-center border-b border-line px-6 py-4 md:border-b-0 md:border-r">
                  <div className="text-center">
                    <div className="border border-foreground px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider">Policy gate</div>
                    <div className="mt-1.5 font-mono text-[10px] text-dim">tier from code</div>
                  </div>
                </div>
                <ul className="divide-y divide-line">
                  {(
                    [
                      ["Routine", "A post in the approved plan, a menu answer, a loyalty stamp", "Buna acts and logs it", false],
                      ["Notable", "A change of post mix or timing, a plan change inside the budget", "Buna acts and tells you", false],
                      ["Important", "A new offer, a goal or budget change, messaging every customer", "Waits for your OK", true],
                    ] as const
                  ).map(([tier, ex, who, important]) => (
                    <li key={tier} className="grid gap-1 px-4 py-3 sm:grid-cols-[6rem_1fr_auto] sm:items-center sm:gap-4">
                      <span className={`font-mono text-[11px] uppercase tracking-wider ${important ? "text-crema" : ""}`}>{tier}</span>
                      <span className="text-[13px] text-muted-foreground">{ex}</span>
                      <span className={`font-mono text-[11px] ${important ? "text-crema" : "text-dim"}`}>{who}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="mt-4 grid border border-dashed border-line-strong md:grid-cols-3">
              {(
                [
                  ["You decide", ["Approve every new offer", "Edit or skip any post", "Pause with /pause", "Change the goal any time"]],
                  ["Every customer counted", ["One code per person per offer", "Works once, in the window", "Only your staff can redeem", "No visit counted twice"]],
                  ["Your customers' choice", ["Offers only to who opted in", "/stop ends messages", "/mydata shows their data", "/delete removes it"]],
                ] as const
              ).map(([h, items], i) => (
                <div key={h} className={`p-4 ${i > 0 ? "border-t border-dashed border-line-strong md:border-l md:border-t-0" : ""}`}>
                  <div className="font-mono text-[11px] uppercase tracking-wider">{h}</div>
                  <ul className="mt-3 space-y-1.5 text-[13px] text-muted-foreground">
                    {items.map((t) => (
                      <li key={t} className="flex gap-2">
                        <span className="text-dim" aria-hidden>
                          +
                        </span>
                        {t}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>

            <div className="mt-4 grid gap-4 border border-dashed border-line-strong p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
              <div>
                <div className="font-mono text-[11px] uppercase tracking-wider">⊘ Never</div>
                <p className="mt-2 text-[13px] text-muted-foreground">Five errors Buna is built never to make. Each one has a check in code and a test.</p>
              </div>
              <div className="flex flex-wrap content-start gap-2">
                {["A wrong price", "An invented offer", "A redemption lost or counted twice", "An important action without your OK", "A message to someone who didn't opt in"].map((t) => (
                  <Chip key={t} className="uppercase tracking-wider">
                    {t}
                  </Chip>
                ))}
              </div>
            </div>
            <div className="mt-4">
              <Because>Approvals are matched to the exact action by a hash of its payload, run once, and expire if you don&apos;t answer.</Because>
            </div>
          </section>

          {/* 05 */}
          <section id="questions" aria-labelledby="faq-h" className="scroll-mt-14 pt-20">
            <SectionHead id="faq-h" title="Questions" index={5} total={TOTAL} />
            <ul className="mt-6 border-t border-line">
              {faqs.map(([q, a], i) => (
                <li key={q} className="border-b border-line">
                  <details className="group">
                    <summary className="flex cursor-pointer list-none items-center gap-4 py-3.5 text-[14px] [&::-webkit-details-marker]:hidden">
                      <span className="font-mono text-[11px] text-dim">{String(i + 1).padStart(2, "0")}</span>
                      <span className="flex-1">{q}</span>
                      <Plus className="size-3.5 text-dim transition-transform group-open:rotate-45" aria-hidden />
                    </summary>
                    <p className="max-w-3xl pb-4 pl-9 text-[13.5px] leading-relaxed text-muted-foreground">{a}</p>
                  </details>
                </li>
              ))}
            </ul>
          </section>

          <section className="relative mt-20 border border-line p-6 sm:p-8">
            <Marks />
            <TwoTone lead="Start with a five-minute brief." rest="Buna writes the plan; you approve it once." className="max-w-2xl text-2xl leading-tight font-medium sm:text-3xl" />
            <div className="mt-6 flex flex-wrap items-center gap-2">
              <Link href={HIRE} className="inline-flex h-10 items-center gap-2 bg-crema px-5 text-sm font-medium text-crema-foreground transition-colors hover:bg-crema/85">
                Hire Buna <ArrowRight className="size-4" aria-hidden />
              </Link>
              <Link href="/auth/sign-in?redirectTo=/welcome" className="inline-flex h-10 items-center gap-1.5 border border-line-strong px-5 text-sm transition-colors hover:bg-accent">
                See the demo café <ArrowUpRight className="size-3.5" aria-hidden />
              </Link>
            </div>
            <div className="mt-4">
              <Trust />
            </div>
          </section>

          <footer className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4 font-mono text-[11px] text-dim">
            <span>Buna · built for the Brain³ Level 1 assignment</span>
            <span lang="am">ለአዲስ አበባ ካፌዎች የማርኬቲንግ ሠራተኛ</span>
            <span className="xl:hidden">
              <ThemeToggle />
            </span>
          </footer>
        </main>
      </div>
    </div>
  );
}
