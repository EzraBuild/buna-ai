"use client";

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { PlatformGlyph, type PlatformKey } from "@/components/platform-glyph";
import s from "./cafe-scene.module.css";

/*
 * Buna's signature illustration: an original isometric line drawing of a small Addis café.
 * Press "Pour": steam rises from the jebena, a post flies out to four platforms,
 * a customer walks in, and their code turns into "redeemed".
 */

/* ---------- isometric geometry ---------- */
const K = 1.3;
const C = Math.cos(Math.PI / 6);
const OX = 222;
const OY = 178;
const NS = "non-scaling-stroke";
type Pt = readonly [number, number];
const r2 = (n: number) => Math.round(n * 100) / 100;
/** World (x, y, z) to screen. x runs down-right, y down-left, z up. */
const p = (x: number, y: number, z: number): Pt => [r2(OX + (x - y) * C * K), r2(OY + (x + y) * 0.5 * K - z * K)];
const poly = (...ps: Pt[]) => ps.map(([a, b]) => `${a},${b}`).join(" ");
const seg = (a: Pt, b: Pt) => `M${a[0]} ${a[1]}L${b[0]} ${b[1]}`;
/** Text on the back wall (a plane facing +y): the baseline runs along +x. */
const onBackWall = (x: number, y: number, z: number) => {
  const [ox, oy] = p(x, y, z);
  return `matrix(${r2(C * K)} ${r2(0.5 * K)} 0 ${K} ${ox} ${oy})`;
};
/** Text on the left wall (a plane facing +x): the baseline runs along -y, so it reads left to right. */
const onLeftWall = (x: number, y: number, z: number) => {
  const [ox, oy] = p(x, y, z);
  return `matrix(${r2(C * K)} ${r2(-0.5 * K)} 0 ${K} ${ox} ${oy})`;
};
/** A circle of radius r on a horizontal plane becomes this ellipse. */
const RX = Math.SQRT2 * C * K;
const RY = Math.SQRT2 * 0.5 * K;

const GRID = (() => {
  const d: string[] = [];
  for (let x = -100; x <= 300; x += 20) d.push(seg(p(x, -80, -8), p(x, 260, -8)));
  for (let y = -80; y <= 260; y += 20) d.push(seg(p(-100, y, -8), p(300, y, -8)));
  return d.join("");
})();
const FLOOR = (() => {
  const d: string[] = [];
  for (let x = 20; x < 200; x += 20) d.push(seg(p(x, 0, 0), p(x, 160, 0)));
  for (let y = 20; y < 160; y += 20) d.push(seg(p(0, y, 0), p(200, y, 0)));
  return d.join("");
})();
const SLATS = [112, 124, 136, 148, 160, 172].map((x) => seg(p(x, 86, 5), p(x, 86, 35))).join("") + [68, 78].map((y) => seg(p(176, y, 5), p(176, y, 35))).join("");
const DOOR = poly(p(6, 42, 0), p(6, 74, 0), p(6, 74, 78), p(6, 42, 78));
const SKYLINE = (
  [
    [120, 58], [128, 58], [128, 66], [136, 66], [136, 61], [146, 61], [146, 73], [152, 73], [152, 63], [162, 63], [162, 69], [168, 69], [168, 57], [176, 57],
  ] as const
)
  .map(([x, z], i) => `${i ? "L" : "M"}${p(x, 6, z).join(" ")}`)
  .join("");

/* ---------- key points ---------- */
const J = p(122, 70, 44); // where the jebena stands on the counter
const JS = 0.74; // jebena drawing scale
const SPOUT: Pt = [r2(J[0] + 15.1 * JS), r2(J[1] - 22.9 * JS)];
const ORIGIN: Pt = [J[0], r2(J[1] - 31)]; // posts leave from the jebena
const CUP = p(144, 67, 48.4);
const TAG = p(170, 82, 44);
const WALK_FROM = p(0, 54, 0);
const WALK_TO = p(110, 101, 0);
const TILES: { key: PlatformKey; label: string; x: number; y: number }[] = [
  { key: "FACEBOOK", label: "FACEBOOK", x: 492, y: 74 },
  { key: "INSTAGRAM", label: "INSTAGRAM", x: 532, y: 138 },
  { key: "TIKTOK", label: "TIKTOK", x: 490, y: 202 },
  { key: "TELEGRAM", label: "TELEGRAM", x: 530, y: 266 },
];

/* ---------- small drawing parts ---------- */
function Box({ x, y, z, w, d, h }: { x: number; y: number; z: number; w: number; d: number; h: number }) {
  return (
    <g>
      <polygon className={`${s.face} ${s.top}`} points={poly(p(x, y, z + h), p(x + w, y, z + h), p(x + w, y + d, z + h), p(x, y + d, z + h))} vectorEffect={NS} />
      <polygon className={`${s.face} ${s.left}`} points={poly(p(x, y + d, z), p(x + w, y + d, z), p(x + w, y + d, z + h), p(x, y + d, z + h))} vectorEffect={NS} />
      <polygon className={`${s.face} ${s.right}`} points={poly(p(x + w, y, z), p(x + w, y + d, z), p(x + w, y + d, z + h), p(x + w, y, z + h))} vectorEffect={NS} />
    </g>
  );
}

function Cyl({ x, y, z, r, h }: { x: number; y: number; z: number; r: number; h: number }) {
  const [cx, yb] = p(x, y, z);
  const yt = r2(yb - h * K);
  const rx = r2(RX * r);
  const ry = r2(RY * r);
  const l = r2(cx - rx);
  const rr = r2(cx + rx);
  return (
    <g>
      <path className={`${s.face} ${s.right}`} d={`M${l} ${yb}A${rx} ${ry} 0 0 0 ${rr} ${yb}L${rr} ${yt}A${rx} ${ry} 0 0 0 ${l} ${yt}Z`} vectorEffect={NS} />
      <ellipse className={`${s.face} ${s.top}`} cx={cx} cy={yt} rx={rx} ry={ry} vectorEffect={NS} />
    </g>
  );
}

function Jebena() {
  return (
    <g transform={`translate(${J[0]} ${J[1]}) scale(${JS})`}>
      <ellipse className={`${s.face} ${s.left}`} cx={0} cy={0} rx={8} ry={2.8} vectorEffect={NS} />
      {/* handle and spout first, so the round body covers their ends */}
      <path className={s.line} d="M-2.6 -31C-14 -31 -16 -16 -9.6 -13" vectorEffect={NS} />
      <path className={s.line} d="M-2.6 -28.4C-11.4 -28.4 -12.6 -18 -8.4 -15.4" vectorEffect={NS} />
      <path className={`${s.face} ${s.right}`} d="M6.5 -12.5L16 -21.8L14.2 -24L8.6 -18.8Z" vectorEffect={NS} />
      <circle className={`${s.face} ${s.top}`} cx={0} cy={-11} r={11} vectorEffect={NS} />
      <path className={`${s.line} ${s.faint}`} d="M-8 -6Q0 -1 8 -6" vectorEffect={NS} />
      <path className={`${s.face} ${s.right}`} d="M-3.4 -20.4L-2.4 -36L2.4 -36L3.4 -20.4Z" vectorEffect={NS} />
      <ellipse className={`${s.face} ${s.top}`} cx={0} cy={-36} rx={3.6} ry={1.3} vectorEffect={NS} />
      {/* straw stopper */}
      <path className={s.line} d="M-1.4 -37L-2.6 -41.5M0 -37.2L0.2 -42.5M1.4 -37L2.8 -41" vectorEffect={NS} />
    </g>
  );
}

function Plant() {
  const [tx, ty] = p(186, 20, 12);
  const leaves = [
    `M${tx} ${ty}Q${tx - 10} ${ty - 14} ${tx - 15} ${ty - 30}Q${tx - 4} ${ty - 18} ${tx} ${ty}Z`,
    `M${tx} ${ty}Q${tx - 2} ${ty - 20} ${tx + 3} ${ty - 36}Q${tx + 5} ${ty - 18} ${tx} ${ty}Z`,
    `M${tx} ${ty}Q${tx + 10} ${ty - 12} ${tx + 17} ${ty - 26}Q${tx + 6} ${ty - 12} ${tx} ${ty}Z`,
    `M${tx} ${ty}Q${tx - 14} ${ty - 6} ${tx - 22} ${ty - 14}Q${tx - 10} ${ty - 4} ${tx} ${ty}Z`,
    `M${tx} ${ty}Q${tx + 14} ${ty - 4} ${tx + 22} ${ty - 9}Q${tx + 10} ${ty - 1} ${tx} ${ty}Z`,
  ];
  return (
    <g>
      <Cyl x={186} y={20} z={0} r={7} h={12} />
      {leaves.map((d) => (
        <path key={d} className={s.leaf} d={d} vectorEffect={NS} />
      ))}
    </g>
  );
}

function Customer() {
  // Feet at (0, 0); about 73 px tall. A netela (shawl) crosses the shoulder; a phone holds the code.
  return (
    <g className={s.bob}>
      <path className={s.line} d="M-3.5 0L-2 -30M3.5 0L2 -30" vectorEffect={NS} />
      <path className={`${s.face} ${s.top}`} d="M-7 -31L-8 -56Q0 -61 8 -56L7 -31Z" vectorEffect={NS} />
      <path className={`${s.line} ${s.faint}`} d="M-8 -55L7 -38M-7.4 -50.5L3.6 -37.6" vectorEffect={NS} />
      <path className={s.line} d="M-8 -54L-11 -36M8 -54L11 -38" vectorEffect={NS} />
      <rect className={s.paper} x={9} y={-41} width={5} height={8} vectorEffect={NS} />
      <circle className={`${s.face} ${s.top}`} cx={0} cy={-66} r={7} vectorEffect={NS} />
    </g>
  );
}

/* ---------- the sequence ---------- */
type Phase = "idle" | "pour" | "post" | "walk" | "code" | "done";
const ORDER: Phase[] = ["idle", "pour", "post", "walk", "code", "done"];
const TIMELINE: [Phase, number][] = [
  ["pour", 0],
  ["post", 1400],
  ["walk", 3200],
  ["code", 5800],
  ["done", 6800],
];
const QUERY = "(prefers-reduced-motion: reduce)";
const subscribeMotion = (cb: () => void) => {
  const mq = window.matchMedia(QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};

function statusFor(phase: Phase, count: number) {
  switch (phase) {
    case "pour":
      return "pouring · steam rising";
    case "post":
      return "posting to 4 platforms";
    case "walk":
      return "posted to 4 platforms · a customer walks in";
    case "code":
      return "a customer walked in · code K7Q-42";
    case "done":
      return `K7Q-42 · redeemed · ${count} customer${count === 1 ? "" : "s"} counted`;
    default:
      return "idle · click pour";
  }
}

/** One pour plus a short rest before the next, when it loops. */
const CYCLE = 9400;

export function CafeScene({ className, loop = true }: { className?: string; loop?: boolean }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const reduced = useSyncExternalStore(subscribeMotion, () => window.matchMedia(QUERY).matches, () => false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [run, setRun] = useState(0);
  const [count, setCount] = useState(0);
  const timers = useRef<number[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);
  const [paused, setPaused] = useState(false);

  const start = useCallback(() => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current.length = 0;
    setRun((r) => r + 1);
    if (reduced) {
      setPhase("done");
      setCount((c) => c + 1);
      return;
    }
    for (const [ph, at] of TIMELINE) {
      const apply = () => {
        setPhase(ph);
        if (ph === "done") setCount((c) => c + 1);
      };
      if (at === 0) apply();
      else timers.current.push(window.setTimeout(apply, at));
    }
  }, [reduced]);

  useEffect(() => {
    const list = timers.current;
    return () => list.forEach((t) => window.clearTimeout(t));
  }, []);

  // Loops by itself while it's on screen; pauses off screen, when paused, or with reduced motion.
  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver !== "function") return;
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { threshold: 0.25 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const looping = loop && !reduced && !paused && inView;
  useEffect(() => {
    if (!looping) return;
    const first = window.setTimeout(start, 400);
    const every = window.setInterval(start, CYCLE);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(every);
    };
  }, [looping, start]);
  const auto = loop && !reduced;

  const at = ORDER.indexOf(phase);
  const reached = (ph: Phase) => at >= ORDER.indexOf(ph);
  const running = phase !== "idle" && phase !== "done";
  const wireState = phase === "post" ? "live" : reached("walk") ? "done" : "idle";
  const walk = phase === "walk" ? "go" : reached("code") ? "done" : null;
  const label = running ? "Pouring…" : phase === "done" ? "Pour again" : "Pour";

  const maskId = `cafe-mask-${uid}`;
  const gradId = `cafe-grad-${uid}`;
  const doorId = `cafe-door-${uid}`;

  return (
    <div className={className} ref={box}>
      <svg
        viewBox="0 0 560 440"
        className={`${s.scene} h-auto w-full`}
        role="img"
        aria-label="Line drawing of a small Addis Ababa café: a jebena coffee pot and sini cups on the counter, a shelf of jars, a menu board, a table with stools and an open door. Press Pour to watch a post go out to Facebook, Instagram, TikTok and Telegram, a customer walk in, and their code get redeemed."
      >
        <defs>
          <radialGradient id={gradId} cx={250} cy={290} r={300} gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#fff" stopOpacity={0.95} />
            <stop offset="0.65" stopColor="#fff" stopOpacity={0.35} />
            <stop offset="1" stopColor="#fff" stopOpacity={0} />
          </radialGradient>
          <mask id={maskId} maskUnits="userSpaceOnUse" x={0} y={0} width={560} height={440}>
            <rect x={0} y={0} width={560} height={440} fill={`url(#${gradId})`} />
          </mask>
          <clipPath id={doorId}>
            <polygon points={DOOR} />
          </clipPath>
        </defs>

        {/* floor grid, fading out */}
        <path className={s.grid} d={GRID} mask={`url(#${maskId})`} vectorEffect={NS} />

        {/* the room */}
        <Box x={0} y={0} z={-8} w={200} h={8} d={160} />
        <path className={s.floor} d={FLOOR} vectorEffect={NS} />
        <Box x={6} y={0} z={0} w={194} d={6} h={120} />
        <Box x={0} y={0} z={0} w={6} d={160} h={120} />

        {/* back wall: window with the city outside, sign, shelf */}
        <polygon className={s.hole} points={poly(p(120, 6, 48), p(176, 6, 48), p(176, 6, 96), p(120, 6, 96))} vectorEffect={NS} />
        <path className={`${s.line} ${s.faint}`} d={SKYLINE} vectorEffect={NS} />
        <path className={s.line} d={seg(p(148, 6, 48), p(148, 6, 96)) + seg(p(120, 6, 72), p(176, 6, 72))} vectorEffect={NS} />
        <Box x={116} y={6} z={45} w={64} d={5} h={3} />

        <Box x={26} y={6} z={80} w={64} d={2.5} h={24} />
        <text className={s.sans} transform={onBackWall(31, 8.5, 91)} fontSize={13} fontWeight={600} lang="am">
          ቡና
        </text>
        <text className={`${s.mono} ${s.dim}`} transform={onBackWall(68, 8.5, 95)} fontSize={4.4} letterSpacing={0.6}>
          COFFEE
        </text>
        <text className={`${s.mono} ${s.dim}`} transform={onBackWall(68, 8.5, 88)} fontSize={4.4} letterSpacing={0.6}>
          ADDIS
        </text>

        <Box x={30} y={6} z={52} w={62} d={12} h={3} />
        <Cyl x={38} y={12} z={55} r={3.5} h={10} />
        <Cyl x={50} y={12} z={55} r={3} h={13} />
        <Cyl x={62} y={12} z={55} r={3.5} h={8} />
        <Cyl x={75} y={12} z={55} r={4} h={11} />
        <Cyl x={86} y={12} z={55} r={3} h={7} />

        {/* left wall: open doorway, menu board */}
        <polygon className={s.hole} points={DOOR} vectorEffect={NS} />
        {/* the threshold and the jamb, seen through the opening (the lintel hides the rest) */}
        <g clipPath={`url(#${doorId})`}>
          <polygon className={`${s.face} ${s.top}`} points={poly(p(0, 42, 0), p(6, 42, 0), p(6, 74, 0), p(0, 74, 0))} vectorEffect={NS} />
          <polygon className={`${s.face} ${s.left}`} points={poly(p(0, 42, 0), p(6, 42, 0), p(6, 42, 78), p(0, 42, 78))} vectorEffect={NS} />
        </g>
        <polygon className={s.line} points={DOOR} vectorEffect={NS} />
        <path className={`${s.line} ${s.faint}`} d={seg(p(10, 46, 0), p(22, 46, 0)) + seg(p(22, 46, 0), p(22, 70, 0)) + seg(p(22, 70, 0), p(10, 70, 0))} vectorEffect={NS} />

        <Box x={6} y={98} z={54} w={1.5} d={42} h={38} />
        <text className={`${s.mono} ${s.dim}`} transform={onLeftWall(7.5, 135, 85)} fontSize={4} letterSpacing={0.6}>
          MENU
        </text>
        {(
          [
            ["ማኪያቶ", "60", 77],
            ["ቡና", "40", 69],
            ["ሻይ", "25", 61],
          ] as const
        ).map(([item, price, z]) => (
          <g key={item}>
            <text className={s.sans} transform={onLeftWall(7.5, 135, z)} fontSize={4.8} lang="am">
              {item}
            </text>
            <text className={s.mono} transform={onLeftWall(7.5, 135, z)} x={33} fontSize={4.6} textAnchor="end">
              {price}
            </text>
          </g>
        ))}

        <Plant />

        {/* the counter, the jebena, the tray of sini cups */}
        <Box x={100} y={58} z={0} w={76} d={28} h={40} />
        <path className={`${s.line} ${s.faint}`} d={SLATS} vectorEffect={NS} />
        <Box x={97} y={55} z={40} w={82} d={34} h={4} />
        <Jebena />
        <Box x={136} y={62} z={44} w={26} d={15} h={1.2} />
        <Cyl x={144} y={67} z={45.2} r={2.3} h={3.2} />
        <Cyl x={152} y={67} z={45.2} r={2.3} h={3.2} />
        <Cyl x={148} y={73} z={45.2} r={2.3} h={3.2} />

        {/* table and stools */}
        <g>
          <Cyl x={28} y={140} z={0} r={1.4} h={13} />
          <Cyl x={28} y={140} z={13} r={5.5} h={2} />
        </g>
        <g>
          <Cyl x={44} y={124} z={0} r={6} h={1.5} />
          <Cyl x={44} y={124} z={1.5} r={2} h={22.5} />
          <Cyl x={44} y={124} z={24} r={13} h={2} />
        </g>
        <g>
          <Cyl x={62} y={132} z={0} r={1.4} h={13} />
          <Cyl x={62} y={132} z={13} r={5.5} h={2} />
        </g>

        {/* animated layer: restarts on every pour */}
        <g key={run}>
          {phase !== "idle" && (
            <g className={s.steam}>
              {[-1, 0, 1].map((i) => {
                const x0 = r2(SPOUT[0] + i * 4.2);
                const y0 = r2(SPOUT[1] - 3 - Math.abs(i) * 1.5);
                return <path key={i} d={`M${x0} ${y0}c-3 -4.5 3 -8.5 0 -13s-3 -8.5 0 -13`} vectorEffect={NS} />;
              })}
            </g>
          )}
          {phase === "pour" && <path className={s.stream} d={`M${SPOUT[0]} ${SPOUT[1]}Q${r2(SPOUT[0] + 9)} ${r2(SPOUT[1] - 1)} ${CUP[0]} ${r2(CUP[1] - 1)}`} vectorEffect={NS} />}

          {walk && (
            <g
              className={s.person}
              data-walk={walk}
              style={{ "--sx": `${WALK_FROM[0]}px`, "--sy": `${WALK_FROM[1]}px`, "--ex": `${WALK_TO[0]}px`, "--ey": `${WALK_TO[1]}px` } as CSSProperties}
            >
              <Customer />
            </g>
          )}
        </g>

        {/* the code tag on the counter */}
        <g transform={`translate(${TAG[0]} ${TAG[1]})`}>
          <g className={s.tag} data-shown={reached("code")} data-flipped={phase === "done"}>
            <path className={`${s.line} ${s.dashed}`} d="M0 0L18 -40" vectorEffect={NS} />
            <circle className={s.ink} r={1.6} />
            <g className={s.flipA}>
              <rect className={s.paper} x={8} y={-60} width={68} height={20} vectorEffect={NS} />
              <text className={`${s.mono} ${s.dim}`} x={14} y={-52.5} fontSize={5} letterSpacing={0.5}>
                CODE · CLAIMED
              </text>
              <text className={s.mono} x={14} y={-43.5} fontSize={8.5} fontWeight={500}>
                K7Q-42
              </text>
            </g>
            <g className={s.flipB}>
              <rect className={s.cremaPaper} x={8} y={-60} width={68} height={20} vectorEffect={NS} />
              <path className={s.cremaLine} d="M14 -50L16.4 -47.6L20.6 -52.2" strokeWidth={1.4} vectorEffect={NS} />
              <text className={`${s.mono} ${s.crema}`} x={25} y={-47} fontSize={8.5} fontWeight={500} letterSpacing={0.4}>
                REDEEMED
              </text>
            </g>
          </g>
        </g>

        {/* where the post goes */}
        {TILES.map((t) => (
          <path key={`w-${t.key}`} className={s.wire} data-state={wireState} d={`M${ORIGIN[0]} ${ORIGIN[1]}L${t.x} ${t.y}`} vectorEffect={NS} />
        ))}
        {TILES.map((t, i) => {
          const on = reached("post");
          return (
            <g key={t.key} className={s.tile} data-on={on}>
              <rect className={`${s.face} ${s.left}`} x={t.x - 13} y={t.y - 13} width={32} height={32} vectorEffect={NS} />
              <rect className={`${s.face} ${s.top} ${s.tileFace}`} x={t.x - 16} y={t.y - 16} width={32} height={32} vectorEffect={NS} />
              <svg x={t.x - 8} y={t.y - 8} width={16} height={16} className={s.glyph}>
                <PlatformGlyph platform={t.key} className="" />
              </svg>
              <text className={`${s.mono} ${s.dim}`} x={t.x} y={t.y + 29} fontSize={6.5} letterSpacing={0.6} textAnchor="middle">
                {t.label}
              </text>
              <g transform={`translate(${t.x + 16} ${t.y - 16})`}>
                <g className={s.check} data-on={on} style={{ transitionDelay: phase === "post" ? `${i * 250 + 700}ms` : "0ms" }}>
                  <circle className={s.paper} r={5.5} vectorEffect={NS} />
                  <path className={s.line} d="M-2.4 0L-0.6 1.8L2.6 -1.6" strokeWidth={1.2} vectorEffect={NS} />
                </g>
              </g>
            </g>
          );
        })}

        {/* the posts in flight */}
        {phase === "post" && (
          <g key={`cards-${run}`}>
            {TILES.map((t, i) => (
              <g key={t.key} transform={`translate(${ORIGIN[0]} ${ORIGIN[1]})`}>
                <g className={s.card} style={{ "--dx": `${r2(t.x - ORIGIN[0])}px`, "--dy": `${r2(t.y - ORIGIN[1])}px`, "--delay": `${i * 250}ms` } as CSSProperties}>
                  <rect className={s.paper} x={-12} y={-8} width={24} height={16} vectorEffect={NS} />
                  <rect className={`${s.line} ${s.faint}`} x={-9} y={-5} width={6} height={6} vectorEffect={NS} />
                  <path className={s.line} d="M-1 -4H8M-1 -1H5M-9 3.5H8" vectorEffect={NS} />
                </g>
              </g>
            ))}
          </g>
        )}
      </svg>

      <div className="mt-2 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={auto ? () => setPaused((v) => !v) : start}
          disabled={!auto && running}
          aria-pressed={auto ? !paused : undefined}
          aria-label={auto ? (paused ? "Play: loop how Buna brings in a customer" : "Pause the animation") : running ? "Pouring" : phase === "done" ? "Pour again: replay how Buna brings in a customer" : "Pour: watch how Buna brings in a customer"}
          className="inline-flex h-8 shrink-0 items-center gap-2 border border-border px-3 font-mono text-[11px] uppercase tracking-[0.1em] text-foreground transition-colors hover:bg-foreground hover:text-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--crema)] disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent disabled:hover:text-foreground"
        >
          <span aria-hidden className="size-1.5 bg-current" />
          {auto ? (paused ? "Play" : "Pause") : label}
        </button>
        <p aria-live={auto && !paused ? "off" : "polite"} className="min-w-0 truncate text-right font-mono text-[11px] text-muted-foreground">
          {statusFor(phase, count)}
        </p>
      </div>
    </div>
  );
}
