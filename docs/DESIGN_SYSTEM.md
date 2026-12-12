# Buna design system

Buna follows the design language of Ezra's other products. This brief records what they share, then how Buna uses it. Reference screenshots are in `docs/screenshots/reference/`.

## What the four sites share

| | Doorknock | Ebb | Aura | AtlasOps |
|---|---|---|---|---|
| Layout | Split screen: sticky left panel (illustration, headline, CTAs, trust line), scrolling right pane with numbered tabs `01 README … 05 QUESTIONS` | One framed column with full-height side rails; `+` crosshairs where horizontal dividers meet the rails | Full-width bands; three columns ruled edge to edge | Full-width dashboard: KPI row, heatmap, live feed, dense table |
| Type | Geist 400, `-0.025em` headlines; Geist Mono for tabs, counters (`01 / 05`), chips, trust line | Geist 500, 72px hero at `-0.05em`, 40px section heads | Mono two-tone headlines, second phrase dimmed | Geist + Geist Mono; mono 11px uppercase labels, mono IDs |
| Colour | `#000`, white text at 100 / 75 / 45 / 30% | `#050505`, `#fafafa`, `#a1a1a1` muted | Navy hero, then light | Near-black, colour only in status chips |
| Lines | 1px white/10 hairlines; `+` ticks at grid joints; dashed boxes for "never" | Rails at white/9% | Column rules | Corner brackets on KPI cards |
| Shape | Square corners, solid white primary button, outlined secondary | Square, product window with real UI | Rounded cards (the exception) | 2px chips: tint at 15%, border at 30% |
| Show, don't tell | Every feature card ends in a small real UI piece (`draft → you approve → sent`, a match bar, a chip) | The real app window in the hero | Each step has a small real UI card | It *is* the product |

Common rules: near-black and white, colour only where it carries meaning, mono for anything that is data or metadata, hairlines and visible structure instead of shadows, and plain, specific words.

## How Buna uses it

**Theme.** Dark by default (`#050505`, `#fafafa`), with a light theme toggle (`#fafaf9`, `#0a0a0a`). The choice is stored in `localStorage` and applied before first paint.

**One accent: crema.** A warm coffee amber (`#e3a35a` dark, `#9a5a1c` light, both ≥ 4.5:1 on their background). It is used only for the one thing that matters on a screen: the primary "Hire Buna" call to action, the goal's progress, a code turning into "redeemed", the current hiring step, and the focus ring. Everything else is monochrome.

**Status colours** appear only in chips and meters, never as decoration, and always with a label or icon: on track (green), at risk (yellow), off track (red), info (blue). Each is tinted at 15% with a 30% border, AtlasOps style.

**Type.**
- Geist for text, and for headlines at weight 500 with tight tracking (`-0.04em` at hero sizes).
- Geist Mono for labels, numbers, codes, IDs, times, chips and metadata. Labels are 11px, uppercase, `0.1em` letter spacing, at 50% opacity in dark and 58% in light (both at least 4.5:1).
- Noto Sans Ethiopic follows Geist in both font stacks, so Amharic falls back glyph by glyph at the same size and weight.
- Two-tone headlines: the second phrase is dimmed to 40%.

**Lines and structure.**
- 1px hairlines at 9% (dark) or 9% black (light). Stronger lines at 16% for inputs and hover.
- Grid lines run edge to edge. `+` crosshair marks sit where lines meet (`<Marks />`), and KPI cards get corner brackets (`<Corners />`).
- Square corners everywhere. Chips have 2px corners.
- No shadows, gradients or glows. Depth comes from a 2% lighter surface (`--card`).

**Components.**
- `SectionHead`: a title, a hairline that fills the row, then `02 / 05` in mono.
- `MonoLabel`, `Chip` (solid, outline, dashed; tones good, warn, bad, info, brand), `Kbd`, `ProductWindow`, `TwoTone`.
- Buttons: solid white primary, outlined secondary, crema for the single most important action, ghost for toolbars. 36px tall, square.
- Tables: mono uppercase headers with sort arrows, mono IDs and times, 40px rows, a filter bar above, status chips in cells.

**Motion.** Small and purposeful: 150ms hover and focus transitions, a 300ms rise on first view, a pulsing live dot, and the café illustration. All of it stops under `prefers-reduced-motion`.

**Accessibility.** Body text and labels at least 4.5:1. A visible 2px crema focus ring with an offset. Every control is keyboard reachable, and tabs and the stepper use arrow keys. Every input has a label.

## Screens

**Landing.** Doorknock split screen on desktop. The left panel is sticky: the café illustration, the two-tone headline, *Hire Buna* (crema) and *Sign in* (outlined), and the trust line `✓ You approve every new offer ✓ Every customer counted ✓ Free to try`. The right pane scrolls under the numbered tabs `01 What it does`, `02 How it works`, `03 The team`, `04 Guardrails` and `05 Questions`. 01 shows the real dashboard in a product window, as Ebb does. 02 is an interactive stepper through the nine loop steps, each showing that step's real UI. 03 holds six agent cards, each with a live snippet. 04 shows the policy gate, the tiers and the five errors that never happen as UI pieces. 05 is a numbered accordion. On phones it stacks: the illustration, the headline and CTAs, then the sections, with the tabs scrolling sideways.

**Signature illustration.** An original isometric line-art Addis café: a corner room with a door and a window, a counter with a jebena and sini cups, a shelf, a table and stools. Click *Pour*: steam rises, a post flies out to the Facebook, Instagram, TikTok and Telegram tiles, a customer walks in, and the code `K7Q-42` turns into *redeemed* in crema. It is SVG and CSS, and under reduced motion it jumps straight to each state.

**Auth.** Split page: the brand panel with the illustration on the left, Better Auth UI on the right, styled through the shadcn tokens above. It covers loading, error, expired session and Google-not-configured states.

**Hiring.** Two panes. The conversation (job → why → measure → baseline → plan) is on the left. On the right, the goal contract fills in live as a mono spec sheet: job in the owner's words, why, off limits, target, window, deadline, budget, baseline, plan. Each answered row has *Edit*, which goes back to that step. When the plan is approved the contract is stamped *Signed* with the date and both parties.

**Dashboard.** It uses the full width: a slim left sidebar (icons and labels; icons only at `lg`), and a top bar with ⌘K search, a live indicator (time of the last tick) and the theme toggle. *Today* has four KPI cards (goal progress with forecast and status; codes claimed vs redeemed; discount spent against the budget; approvals waiting), a redemption heatmap by day and hour, a live agent activity feed and the plan timeline. Every other screen (Goal & plan, Post studio, Results, Customers, Agents, Quality, Setup, Telegram sandbox) gets the same density: multi-column on wide screens, tables with filters and sorting, and designed empty, loading and error states.

**Widths checked:** 1920, 1440, 1024 and 390, in both themes.
