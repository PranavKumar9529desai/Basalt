# Basalt Landing Page — Design & Architecture Spec

> Decision log, narrative blueprint, and motion spec for `apps/web` — the standalone Basalt marketing & product landing site. Aligned directly with [`docs/docs-web-design-spec.md`](./docs-web-design-spec.md) and grounded in [`README.md`](../README.md), [`packages/theme`](../packages/theme/README.md), and [`assets/branding/`](../assets/branding/).
>
> **Status:** Planning / Spec locked. No implementation started.

---

## 1. Locked Decisions

### Platform, Topology & Delivery
| Area | Decision | Notes |
| --- | --- | --- |
| **App Separation** | **Dedicated `apps/web` alongside `apps/docs-web`** | Keep documentation (`apps/docs-web`) and the flagship landing page (`apps/web`) as separate Astro apps with independent deploy cadences, while unifying brand, tokens, typography, and top-level navigation. |
| **Framework / Stack** | **Astro** (static output) + **GSAP** (`ScrollTrigger`, `Flip`, `SplitText`) | Zero-JS baseline HTML; hydrate/load GSAP only for intentional motion sequences and interactive islands. Matches `apps/docs-web`'s Astro toolchain. |
| **Hosting & Domains** | **Cloudflare Pages** (separate Pages project) | Pre-domain: `apps/web` on its own `*.pages.dev` project linking `Docs` → `https://basalt-docs-83p.pages.dev/docs/intro` (and `apps/docs-web` linking back to the landing page). Post-domain: `basalt.<tld>` → `apps/web`, `docs.basalt.<tld>` (or `/docs/*` Worker route) → `apps/docs-web`. |
| **Target Aesthetic** | **Machined obsidian craft** (Linear / Zed / Raycast / Teenage Engineering restraint) | Grounded in [`basalt-mark.svg`](../assets/branding/basalt-mark.svg): dark faceted basalt monolith columns, 1px hairline mineral strata, and one surgical magma-ember seam (`--sat-accent-primary`, `#f0753a` in default `dark` theme). |

### Visual System & Shared Tokens (Unified with `docs-web`)
| Area | Decision | Notes |
| --- | --- | --- |
| **Token Source of Truth** | **Consume `packages/theme` (`--sat-*` OKLCH tokens)** | Reuse `packages/ui/src/styles/globals.css` + `@workspace/theme/manifest` directly. 3-tier surface depth (`--sat-surface-2`, `--sat-surface-1`, `--sat-editor-popover-bg`), 1px `--sat-layout-border` hairlines, zero raw hex palettes or Tailwind color classes. |
| **Typography Voice** | **Editorial-Architectural hybrid** (self-hosted `@fontsource-variable/*`) | Identical to `docs-web`: `Newsreader Variable` (`opsz` 72, tight tracking) for sculptural display headlines; `Inter Variable` (`cv02`/`cv03`/`cv04`/`cv11`, `tabular-nums`) for UI chrome, section heads, and body copy; `JetBrains Mono Variable` for telemetry, file formats, code snippets, and flat weightless `<kbd>` chips. |
| **Active & Focus Restraint** | **Achromatic tonal states, zero neon glow** | No glowing `box-shadow` focus rings, no purple/cyan SaaS gradients, no decorative mesh blobs. Reserve `--sat-accent-primary` for surgical seams, active signal pulses, and primary actions. |
| **Theme Polarity** | **Dark-first (`dark` / Basalt), live-switchable** | Opens in default `dark` (**Basalt**). Live theme controls mutate `data-theme` on `<html>` (or preview stage) using Basalt's real build-time APCA-verified `[data-theme="<id>"]` CSS blocks. |

### Motion & GSAP Contract
| Rule | Specification |
| --- | --- |
| **Physics** | Machined optical instrument feel — crisp `expo.out` / `power3.out`, short durations (`250–450ms` UI, tight scrub), **zero bounce or rubbery overshoot**. |
| **Native Scroll Only** | **Never hijack native scroll** (no `ScrollSmoother` / heavy wheel-override libraries). Sub-16ms native speed is the brand; fighting the user's trackpad breaks trust. |
| **One Pin Budget** | Maximum **one** `ScrollTrigger` pinned sequence on the entire page (Act II). Every beat inside it is also directly clickable so users are never trapped by scroll. |
| **GPU-Only Properties** | Animate only `transform`, `opacity`, `clip-path`, and SVG stroke offsets — no layout thrash. |
| **Accessibility & Mobile** | Wrap all scroll choreography in `gsap.matchMedia()`. Under `prefers-reduced-motion: reduce` and narrow mobile viewports, skip pinning/scrubbing and present crisp, direct click-driven states. |

---

## 2. Anti-Slop Manifesto (Explicitly Banned)

To keep Basalt's page unmistakably credible to Obsidian power users, systems engineers, and Hacker News readers, the following generic landing-page clichés are **strictly forbidden**:

1. **No fake social proof** — zero invented testimonials, zero "Trusted by 50,000+ thinkers" claims, zero filler logo walls.
2. **No unarchived multiplier claims** — `README.md` explicitly notes no head-to-head Obsidian benchmark is committed yet, so **never print "10× faster than Obsidian"**. Quote real dated 25k-note archive figures verbatim with links to `docs/benchmarks/`.
3. **No generic 3-column icon-card grids** ("Blazing Fast / Secure / Beautiful").
4. **No Zapier/Notion-style floating "integrations orbit"** animations.
5. **No decorative AI-slop "cyber network" particle backgrounds** disconnected from real architecture.
6. **No "buzzkill wall of limitations" parked directly above the final Download CTA** — weave honesty naturally inline where each engineering question arises, plus a calm 2-line pre-1.0 note at the close.

---

## 3. Narrative Blueprint: 5 Monumental Acts

Every act owns **one distinct job** in the reader's decision chain — zero repeated beats, zero gadget overload.

```text
Top Bar (minimal sticky hairline + Cmd+K)
  ├─ Act I   · The Statement & Living Hero
  ├─ Act II  · One Window, Zero Plugin Stack   [Single unified GSAP stage: Tour + Plugin Replacement + Plain-File X-Ray]
  ├─ Act III · The Rust Engine Cutaway         [4-layer architectural schematic + verbatim 25k-note telemetry ledger]
  ├─ Act IV  · Engineered Craft                [Two contrasting spreads: WASM Capability Sandbox + Real 39-Theme APCA Engine]
  └─ Act V   · Open Your Vault                 [Decisive OS-aware Download + install:local + concise pre-1.0 note]
Footer (utilitarian 3-column map)
```

### Navigation Bar (Sticky, Translucent Hairline)
- **Left:** [`basalt-mark-outline.svg`](../assets/branding/basalt-mark-outline.svg) + `Basalt` wordmark + subtle mono version pill (`v0.9.0`).
- **Center:** `Workspace` · `Engine` · `Plugins` · `Themes`
- **Right:** `Docs` (`https://basalt-docs-83p.pages.dev/docs/intro`) · `GitHub` · `Download` · quiet `⌘K` pill.
- **Global `⌘K` / `Ctrl+K` Command Palette:** Floating `--sat-editor-popover-bg` palette for jumping to any Act, switching live Basalt theme, copying `bun run install:local`, opening Docs/GitHub, or triggering OS download.

---

### Act I — The Statement & Living Hero
- **Job:** Communicate what Basalt is and why it matters in under 5 seconds.
- **Visual Signature:** Volcanic obsidian canvas (`--sat-surface-2`) with subtle vertical columnar hairline grid lines echoing `basalt-mark.svg`, and a single razor-thin `--sat-accent-primary` ember seam descending from the headline into the product frame.
- **Copy:**
  - Mono eyebrow: `PRE-1.0 · MIT OPEN SOURCE · LINUX · MACOS · WINDOWS`
  - H1 (`Newsreader Variable`): **Your Obsidian vault. Without the plugin stack.**
  - Subtitle (`Inter Variable`): *Open your existing Markdown folder as-is. Drawing, DQL, Bases, Kanban, Tasks, Calendar, and a WebGL2 Graph—engineered natively on 19 Rust crates.*
- **Actions:**
  - Primary CTA: **OS-aware Download** (`Download for Linux / macOS / Windows · v0.9.0`, linking to GitHub latest release assets, with compact selector for other platforms).
  - Secondary links: **Read the docs** · **GitHub**.
- **Product Visual & Motion:**
  - High-DPI framed [`docs/screenshots/workspace.png`](../docs/screenshots/workspace.png) (or dual-polarity fresh capture via `agent:screenshot`).
  - GSAP `SplitText` masked line entrance (`<400ms`, `expo.out`).
  - Hero window starts at a subtle 3D perspective angle (`rotateX(7deg)`) and scrubs crisply flat to `0deg` on initial scroll.

---

### Act II — "One Window, Zero Plugin Stack" *(The Single GSAP Set-Piece)*
- **Job:** Fuse **plugin replacement**, **interactive product tour**, and **plain-file zero-lock-in proof** into one persistent cinema-grade window — eliminating all repetition.
- **Layout:** Sticky editorial left rail (5 narrative beats, all directly clickable) paired with a stationary, full-scale Basalt window frame on the right.
- **5 Beats Inside the Same Persistent Window:**
  1. **Editor & Properties** (`workspace.png`) — *Replaces:* Editing Toolbar + frontmatter patchwork · *On disk:* plain `.md` + YAML + `[[wikilinks]]`
  2. **Bases & DQL** (`bases.png`) — *Replaces:* Dataview + database view plugins · *On disk:* `.base` + `dataview` code fences
  3. **Kanban & Tasks** (`kanban.png`) — *Replaces:* Kanban + Tasks plugins · *On disk:* `.kanban.md` (`kanban-plugin: board`)
  4. **Event Calendar** (`calendar.png`) — *Replaces:* Calendar + Full Calendar + Periodic Notes · *On disk:* ICS `VEVENT`s inside Markdown notes
  5. **Search Preview & WebGL2 Graph** (`search.png` / `graph.png`) — *Replaces:* Enhanced Search plugins · *On disk:* Tantivy BM25 + Nucleo + Rayon WebGL2 graph *(plus compact format strip acknowledging built-in `.excalidraw.md` Drawing, JSON Canvas 1.0 `.canvas`, Tag Wrangler rename/undo, and Folder view)*
- **Embedded "On Disk" X-Ray Toggle (Built Into Window Chrome):**
  - Top bar of the Basalt window includes a crisp **`Rendered` | `On Disk`** toggle (plus optional draggable split handle).
  - Toggling at any beat peels back the live workspace to reveal the **exact plain-text Markdown / YAML / `.kanban.md` / `.base` / `VEVENT` file** underneath — proving *"Open your folder as-is. Delete Basalt, keep every file."*
- **GSAP Motion:**
  - Single `ScrollTrigger` pinned progression on desktop (`gsap.matchMedia()` disables pin on mobile/reduced-motion).
  - `GSAP Flip` glides the active ember seam indicator between beats; crisp `clip-path` wipe swaps the window canvas cleanly without remounting the outer chrome.

---

### Act III — The Rust Engine Cutaway *(Architecture & Verifiable 25k Telemetry)*
- **Job:** Show *why* Basalt stays responsive at 25,000 notes through systems engineering rather than marketing adjectives.
- **Visual Centerpiece — 4-Layer Architectural Strata Cutaway:**
  - Theme-reactive inline SVG schematic styled with `--sat-*` tokens. A restrained `--sat-accent-primary` ember pulse (GSAP stroke/path animation tied to scroll or clickable operation selector: `Keystroke`, `Open Note`, `DQL Query`, `25k Graph`) traces work across four strata:
    1. **Renderer (Vanilla TS + Single CM6)** — One Lezer grammar & CM6 pipeline (live, reading, source, search preview, PDF); viewport-bounded parse, cached decorations, zero first-party React, zero mirror stores.
    2. **v5 Direct Binary Wire (Node-API)** — Binary note bundles (`open_note_bundle`), columnar `VaultTreeIndex`, `(coreInstanceId, vaultEpoch)` event fencing.
    3. **19 Native Rust Crates** — `Tantivy` BM25 + `Nucleo` fuzzy search, Rust DQL/Bases with source push-down & top-K heaps, `Rayon` 25k-node force layout.
    4. **Plain Disk + `redb` `WorkspaceDb`** — Plain Markdown files remain canonical truth; `redb` holds derived vault state.
- **Directly Beneath — Verifiable 25k-Note Telemetry Ledger (`tabular-nums`):**
  Quotes [`README.md`](../README.md#L161-L172) verbatim with links to `docs/benchmarks/README.md` and relevant ADRs:
  - **`602–689 ms`** — Stage-4 Webview TTI *(target `<800 ms`; latest post-remediation variance `680–1021 ms` noted transparently)*
  - **`10.9 ms`** — `open_note_bundle` binary note load (`1.59 MB`)
  - **`51.6 ms`** — 25k-note `VaultTreeIndex` decode + install (`+2.54 MiB` post-GC)
  - **`13.6–14.0 ms/step`** — 25k-node / ~180k-edge Rayon graph force step *(ADR-0148 final archive pending)*
  - **`≤5 ms` / `≤4 ms`** — DQL 25k scan/filter and sort+limit guide targets
- **Inline Credibility Note:**
  *"No 'N× faster than Obsidian' headline—no head-to-head archive is committed yet. Every figure links to dated 25k-note scorecards, including recorded trade-offs and open gates."*

---

### Act IV — Two Engineered Craft Pillars
Two back-to-back editorial spreads answering the remaining two power-user questions with zero filler:

#### Spread A — Plugins Without the Trust Fall (`wasm32-wasip2` + `wasmtime`)
- **Left (Honest Trade-Off):** Obsidian community plugins run arbitrary JavaScript with ambient filesystem and network access. Basalt takes a stricter boundary: **arbitrary Obsidian JS plugins do not run here, by design.** Plugins are `wasm32-wasip2` components inside `wasmtime` with epoch interruption, per-store memory limits, and sandboxed iframe UI. *"Safer by construction, with a smaller ecosystem today."*
- **Right (Interactive WIT Capability Card):** Syntax-highlighted capability manifest (`vault:read`, `vault:write`, `storage:kv`, `net:http`, `ui:register`). Hovering/clicking a capability highlights the host enforcement boundary and shows how undeclared calls fail closed. Mentions real repo example guests (`Clipper`, `Views`, `Metrics`, `Pomodoro`) with a link to the Plugin SDK docs.

#### Spread B — 39 Themes. Verified by Math, Not Eyeballs.
- **Engineered Proof:** Runs directly on **Basalt's real `--sat-*` token engine** (`packages/theme`), paired with real workspace captures from [`docs/theme-matrix/`](../docs/theme-matrix/).
- **Interactive Control:** Curated 8-theme quick strip (*Basalt / Dark*, *Alabaster / Light*, *Obsidian Baseline*, *Catppuccin Mocha*, *Tokyo Night Light*, *Nord*, *Gruvbox*, *Osaka Jade*) plus a compact `"Browse all 39"` drawer/sheet.
- **GSAP Radial Wipe:** Clicking any swatch triggers a crisp circular `clip-path` radial wipe originating from the clicked button—swapping the workspace preview and updating live token telemetry:
  `52 APCA Lc role pairs · CIE |ΔL*| ≥ 2.5 surface depth · 0 remounts`.

---

### Act V — Open Your Vault *(Decisive Finish)*
- **Visual:** Returns to quiet volcanic stillness with [`basalt-mark.svg`](../assets/branding/basalt-mark.svg) and a restrained ember hairline.
- **Headline:** **Keep your folder. Upgrade the engine.**
- **Download & Build Actions:**
  - Auto-detected primary OS prebuilt release button (`v0.9.0` — Linux AppImage/deb, macOS, Windows) + links to all GitHub Release artifacts.
  - One-click copyable source install bar:
    ```sh
    bun run install:local
    ```
- **First 60 Seconds Shortcut Strip:**
  - `<kbd>Cmd/Ctrl</kbd>+<kbd>O</kbd>` Quick Switcher
  - `<kbd>Cmd/Ctrl</kbd>+<kbd>P</kbd>` 233-Command Palette
  - `<kbd>Cmd/Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd>` Search with Preview
  - `<kbd>Cmd/Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>D</kbd>` New Drawing
- **Compact Pre-1.0 Transparency Footnote (2 calm lines, never killing CTA momentum):**
  *"Pre-1.0 desktop workspace for Linux, macOS, and Windows. Local-first only — no hosted sync, real-time collaboration, JS Templater scripts, or mobile apps. Reads and writes Obsidian's open formats; Basalt is an independent project not affiliated with or endorsed by Obsidian."*

---

### Footer (Utilitarian, 3 Columns)
- **Product:** Workspace · Engine & Benchmarks · Themes · Releases (`v0.9.0`)
- **Documentation:** Introduction · User Guides (DQL, Bases, Kanban, Tasks, Calendar, Graph, Drawing) · Architecture & ADRs · Plugin SDK
- **Project:** GitHub Repository · Issue Tracker · Benchmarks Archive · MIT License

---

## 4. Assets, Performance & Verification Budget

### Asset Pipeline
- **Brand SVGs:** Reuse [`assets/branding/basalt-mark.svg`](../assets/branding/basalt-mark.svg), [`basalt-mark-outline.svg`](../assets/branding/basalt-mark-outline.svg), and [`basalt-wordmark.svg`](../assets/branding/basalt-wordmark.svg).
- **Product Captures:** Reproducible high-DPI captures from `docs/screenshots/` and `docs/theme-matrix/` (converted to optimized WebP/AVIF at build time via Astro's image pipeline, keeping crisp 2× Retina sharpness; optionally refreshed via `agent:screenshot` for dual dark/light parity with `docs-web`).
- **Fonts:** Self-hosted `@fontsource-variable/newsreader`, `@fontsource-variable/inter`, `@fontsource-variable/jetbrains-mono` — zero third-party font network requests.

### Performance & Quality Guardrails (for Implementation Phase)
- [ ] **Token & font parity:** `apps/web/src/**` consumes `--sat-*` tokens from `packages/theme`; zero raw hex/rgb/hsl color literals.
- [ ] **Motion discipline:** Single pinned sequence (Act II), `gsap.matchMedia()` for reduced-motion + mobile fallback, zero native scroll hijacking, zero layout-thrashing animations.
- [ ] **Accuracy gate:** Every benchmark figure, crate count (`19`), command count (`233`), theme count (`39`), and compatibility limit matches `README.md` and `docs/benchmarks/`.
- [ ] **Lighthouse / Core Web Vitals:** Fast static LCP (`<1.2s` on desktop), zero CLS, lazy-loaded offscreen captures, GSAP tree-shaken cleanly.
- [ ] **Visual verification:** Screenshot inspection across desktop (`1440px`) and mobile (`390px`), `dark` (Basalt) + `light` (Alabaster) + reduced-motion state, before deploy.

---

## 5. Planned Implementation Stages (Not Started)

1. **Stage 1 — Scaffold & Shared Token Wiring**
   - Create `apps/web` (Astro static + TypeScript + GSAP + Cloudflare Pages deploy script).
   - Wire `packages/ui/src/styles/globals.css`, `@workspace/theme/manifest`, and self-hosted `@fontsource-variable/*` fonts.
   - Build layout shell, sticky top nav, footer, and global `⌘K` Command Palette.
2. **Stage 2 — Acts I–V + GSAP Choreography**
   - Build Act I (Hero + SplitText + perspective scrub), Act II (Unified persistent window + `Rendered | On Disk` X-ray + `ScrollTrigger`/`Flip`), Act III (theme-reactive 4-layer SVG Engine Cutaway + 25k Telemetry Ledger), Act IV (WASM WIT Capability Card + 39-Theme APCA radial wipe), and Act V (OS-aware Download + `install:local` + shortcuts).
3. **Stage 3 — Asset Optimization, Visual Audit & Cross-Site Wiring**
   - Optimize screenshot/theme-matrix captures (AVIF/WebP), verify desktop + mobile + reduced-motion + dark/light visuals, run `bun run lint` / `astro check` / production build, and cross-link `apps/web` ↔ `apps/docs-web`.
