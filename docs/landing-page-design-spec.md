# Basalt Landing Page Design Spec (`apps/web`)

> Standalone marketing and launch site for **Basalt** (`apps/web`), deployed independently to Cloudflare Pages alongside [`apps/docs-web`](../apps/docs-web/) (`https://basalt-web.pages.dev/docs/intro`).

---

## 1. Strategic Positioning & Separation

- **Separate codebase, unified brand:** `apps/web` is a dedicated static **Astro** site — separate from `apps/docs-web` — so launch visuals, GSAP choreography, and release CTAs evolve freely without tangling with documentation chrome.
- **Same visual DNA:** Consumes Basalt's shipped OKLCH `--sat-*` token graph (`packages/ui/src/styles/globals.css` + `@workspace/theme/manifest`) and self-hosted variable typography (`Newsreader Variable`, `Inter Variable`, `JetBrains Mono Variable`).
- **Product-first narrative:** The landing page shows **what Basalt feels like to write, query, plan, and think in** — never an internal architecture README or ADR lecture. Deep architecture, ADRs, plugin WIT contracts, and benchmark methodology live one click away in Docs.

---

## 2. Anti-Slop & Design Laws

Aligned with `.agents/skills/basalt-design-engineer/SKILL.md`:

- **No box-soup:** Prefer open obsidian negative space, razor-thin `1px` hairlines (`--web-hairline-subtle`), and full-width product visuals over nested bordered cards.
- **No double chrome:** Real Basalt screenshots already carry Basalt's own window chrome; never wrap them in fake outer macOS traffic lights or heavy status bars.
- **No raw colors or ad-hoc font sizes:** Every color comes from `--sat-*` tokens or `color-mix(in oklch, ...)`; every font size comes from `--sat-type-*` (`check-tokens.mjs` + `check-web-design.mjs`).
- **Quiet restraint & ember discipline:** Keep neutral surfaces near-achromatic (`--sat-surface-0/1/2`), use machined tonal controls with a subtle specular top rim, and reserve `--sat-accent-primary` strictly for surgical accents (monolith seam, active `2px` underline, wikilinks, X-Ray divider).
- **No unverified hype:** Never print `"N× faster than Obsidian"` claims, fake testimonials, or invented user counts.

---

## 3. Page Architecture — 6 Product-First Sections

### Top Navigation (`TopNav.astro`)
- Borderless sticky header: transparent over the Hero, frosting smoothly on scroll (`data-scrolled="true"`).
- Left: Basalt monolith mark + `Basalt`.
- Center: `Built-in` · `Features` · `Speed` · `Themes` · `Docs`.
- Right: `GitHub` + machined tonal `Download` CTA.
- Global `⌘K` / `Ctrl+K` Command Palette (`CommandPalette.astro`) opens via keyboard to jump sections, switch any of the 11 live themes, copy `bun run install:local`, or open Docs/Releases.

### Section 1 — Hero (`ActHero.astro`)
- Monumental centered 2-line display headline (*"Your Obsidian vault. Without the plugin stack."*), one concise sentence, OS-detected primary download CTA (`Download for Linux / macOS / Windows`), and quiet `Read the docs →` link.
- Full-width real Basalt split-workspace capture (`workspace.png` on dark themes, automatically swapping to `workspace-light.png` on light themes).
- **GSAP motion:** `SplitText` masked line entrance + scroll-scrubbed sculptural lift (`scale`, `y`, `rotateX` → crisp flat focus).

### Section 2 — Everything Built In (`ActWorkspace.astro`, `#workspace`)
- Focused strictly on native replacements for the Obsidian community plugin stack.
- Borderless horizontal 6-tab bar (`Drawing` · `Dataview` · `Tasks` · `Kanban` · `Calendar` · `Bases`) with a `2px` `--sat-accent-primary` active underline glided by **GSAP `Flip`**.
- Fluid caption row with active headline, description, replaced-plugins note, and `Read guide →` link.
- Unencumbered full-width stage displaying fresh captures from the temporary showcase vault (`drawing.png` live Excalidraw canvas + inline `![[...excalidraw.md]]` embed; `dataview.png` and `tasks.png` same-file Source ↔ Rendered splits; `kanban.png`, `calendar.png`, `bases.png`).
- Quiet frosted floating pill tucked in the bottom-right corner (`App` | `Split` | `Plain file`) smoothly animating a draggable vertical X-Ray lens revealing the plain `.md`, `.base`, `.kanban.md`, or `.calendar.md` file on disk.

### Section 3 — Designed for How You Actually Write (`ActCoreFeatures.astro`, `#features`)
- Zero uppercase feature kickers, zero 2-column card soup, and zero Lightbox modal.
- Four alternating 64 / 36 editorial rows pairing calm human typography with properly scaled visuals:
  1. **Edit right beside the render.** (Interactive 4-step pixel-locked macro stage: `Rendered` → `Click` → `Live edit` → `Done`, `920×895`) — shows the full beside-source LaTeX round-trip (clean document → click highlights `contentSpan` → editing updates KaTeX live → blur folds back to clean updated render) alongside Tables, Mermaid, and embedded media.
  2. **Insert anything with `/`.** (Interactive 4-step pixel-locked macro stage: `/` → `/table` → `Pick grid` → `Table`, `860×720`) — quiet floating 4-step pill with GSAP `Flip` thumb that walks smoothly through the complete table-creation gesture in place.
  3. **Find any sentence in milliseconds.** (`search.png`, 64% wide stage) — Instant Search with live reading preview.
  4. **See how your notes connect.** (`graph.png`, 64% wide stage) — WebGL2 Knowledge Graph.

### Section 4 — Built for 25,000 Notes (`ActEngine.astro`, `#speed`)
- Editorial speed & ownership spread with zero card boxes:
  - Headline: *"Fast at 25 notes. Still fast at 25,000."*
  - Three monumental hairline-divided figures: **`<16 ms`** typing budget · **`10.9 ms`** binary note load (`10.88–10.95 ms` mean for a `1.59 MB` `open_note_bundle` in the 25k-note archive) · **`0`** lock-in or accounts.
  - Borderless open-formats ownership strip (`.md`, `.base`, `.kanban.md`, `.canvas`, `.excalidraw.md`) + quiet link to the repo's 25k-note benchmarks archive.
- **GSAP motion:** Horizontal hairline draw-in (`scaleX`), staggered typographic rise, and smooth numeric count-up (`10.9 ms`, `<16 ms`).

### Section 5 — Themes (`ActCraft.astro`, `#themes`)
- Headline: *"Crafted for dark rooms and bright mornings."*
- Minimal centered floating pill swatch dock for 8 curated live themes (`Basalt`, `Amoled`, `Graphite`, `Espresso`, `Slate` | `Alabaster`, `Paper`, `Stone`) with a **GSAP `Flip`** active pill indicator.
- Generous live-themed writing canvas displaying a real human note (*Field Notes on Local-First Software*) rendered with Basalt's real `--sat-editor-*` tokens.
- Clicking any swatch re-themes the entire site live via View Transition radial wipe (plus GSAP canvas settle fallback for browsers without View Transitions).

### Section 6 — Quiet Trust & Open Your Vault (`ActDownload.astro`, `#download`)
- Borderless 3-column trust strip separated by vertical hairlines: **Plain files on disk** · **Sandboxed extensions** (WebAssembly with explicit permissions) · **Native & open source** (MIT).
- Centered closing CTA with Basalt mark, OS-detected primary download button, inline `Linux · macOS · Windows` links, copyable `$ bun run install:local` command, borderless keyboard shortcuts row (`⌘O`, `⌘P`, `⌘⇧F`, `⌘⇧D`), and concise pre-1.0 transparency note.
- Minimal 3-column `Footer.astro`.

---

## 4. Technical Stack & Guardrails

- **Framework:** Astro (`output: "static"`) + GSAP `^3.13.0` (`ScrollTrigger`, `Flip`, `SplitText`).
- **Motion safety:** All animations scoped via `gsap.matchMedia("(prefers-reduced-motion: no-preference)")` with `ScrollTrigger.refresh()` wired to fonts/load/hashchange so direct hash navigation (e.g. `/#themes`) never traps elements at `opacity: 0`.
- **Machine gates:** Enforced in `bun run lint` via `scripts/checks/check-tokens.mjs` and `scripts/checks/check-web-design.mjs`, plus `bun run --cwd apps/web typecheck` and `bun run --cwd apps/web build`.
- **Deployment:** `bun run deploy:web` builds the landing and docs sites, merges `apps/docs-web/dist` under `/docs` into `apps/web/dist`, and deploys to Cloudflare Pages project `basalt-web`.
