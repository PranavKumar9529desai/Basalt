# Basalt Docs Website — Design & Architecture Spec

> Decision log and blueprint for rebuilding `apps/docs-web`. All Phase 1 decisions below are locked.

---

## 1. Locked Decisions

### Platform & Delivery
| Area | Decision | Notes |
| --- | --- | --- |
| **Framework / Stack** | **Astro** (static output + MDX / Content Collections) | Replaces Docusaurus 3 + Infima. Zero-JS by default, instant static builds, full control over markup and chrome. |
| **Hosting / Deploy** | **Cloudflare Pages** (`basalt-web` project, `/docs/*`) | Static build merged into the landing deployment via `wrangler pages deploy` (`apps/web/dist`) so docs live at `https://basalt-web.pages.dev/docs/*`. Preserve `/docs/*` route structure so zero existing URLs break. |
| **Scope (Phase 1)** | **Docs experience first** | Landing / marketing page is deferred to a separate session once the docs system is state-of-the-art. Phase 1 keeps a clean, minimal entry into `/docs`. |
| **Content Source** | **Reconcile with `docs/update-docs-content`** | Branch `docs/update-docs-content` (`414eec7b7`) contains the 55-file rewritten docs corpus (`start-here/`, `guides/editor.md`, `guides/themes-and-appearance.md`, `guides/plugins*.md`, `reference/keybindings.md`, `reference/bases-syntax.md`, etc.). Rebuild must target that full corpus, not the stale `main` subset. |

### Visual System & Materiality
| Area | Decision | Notes |
| --- | --- | --- |
| **Design System & Tokens** | **Single source of truth from `packages/theme`** | Consume `packages/ui/src/styles/globals.css` + `typography.css` directly (`--sat-*` OKLCH tokens, 3-tier depth: recessed chrome `--sat-surface-2`, elevated reading sheet `--sat-surface-1`, floating overlay `--sat-editor-popover-bg`, 1px `--sat-layout-border` hairlines, canonical washes). Zero hand-picked hex palettes. |
| **Themes / Polarity** | **Live Basalt theme engine (`dark` + `light` defaults + curated switcher)** | Default dark = `dark` (**Basalt**: volcanic obsidian + restrained magma ember). Default light = `light` (**Alabaster**: crisp gallery white + cool stone chrome). Quiet switcher in top bar & `Cmd+K` exposes Basalt’s curated themes from `@workspace/theme/manifest` (`Basalt`, `Alabaster`, `Paper`, `Espresso`, `Graphite`, `Ink`, `Slate`, `Stone`, `Amoled`, `Modus`, `Vercel`) via `data-theme` on `<html>` with zero extra theme CSS. |
| **Typography Voice** | **Editorial-Architectural hybrid** | Self-hosted workspace variable fonts (`@fontsource-variable/*`, zero external font CDN): `Newsreader Variable` (`font-weight: 400`, `font-variation-settings: "opsz" 72`, `font-optical-sizing: auto`, `-0.032em` tracking) for sculptural page H1 display titles; `Inter Variable` (`cv02`/`cv03`/`cv04`/`cv11`, `tabular-nums`) for all chrome, H2 (`560` weight + subtle top section rule), and silky body prose (`~15.5px`, `1.72` leading, slightly softened dark-mode body ink so headings & bold pop); `JetBrains Mono Variable` for code blocks, inline code, and flat weightless `<kbd>` chips (no 3D bottom lip/underline). |
| **Syntax Highlighting** | **Shiki CSS-variable theme mapped to `--sat-syntax-*`** | Code blocks bind directly to Basalt’s 21 APCA-gated `--sat-syntax-*` and `--sat-editor-code-*` roles — never a foreign Prism/Dracula palette. |

### Information Architecture & Fluid UX
| Area | Decision | Notes |
| --- | --- | --- |
| **Spatial Grammar** | **Basalt workspace layout** | Recessed left navigation rail (`--sat-surface-2`), elevated reading canvas (`--sat-surface-1`) with breakout grid (`66ch` prose / wider for frames, comparisons, diagrams, tables), quiet right outline rail with subtle neutral 1px scrollspy indicator. |
| **Active & Focus Restraint** | **Achromatic tonal states, zero glow** | Zero glowing `box-shadow` focus halos on search bars/inputs (crisp 1px neutral hairline shift only). Zero primary-color bottom or left bars on active nav/sidebar/tab pills — use calm neutral `--sat-wash-active` / elevated `--sat-surface-1` + `--sat-text-primary` weight contrast. Reserve `--sat-accent-primary` strictly for prose links and minimal semantic accents. |
| **Navigation Model** | **Scoped top-level sections** | Top bar switches between major sections (`Start Here`, `Guides`, `Reference`, `Architecture`); left sidebar displays only the active section to stay compact and scannable with no nested scrollbar clutter. Prev/Next cards with 1-line summaries at page footers. |
| **Fluidity** | **Astro View Transitions (`ClientRouter`)** | Persistent chrome across navigations; smooth canvas transition with zero sidebar flash or scroll reset, respecting `prefers-reduced-motion`. |
| **Search & Command Palette** | **Basalt-native `Cmd+K` palette (Pagefind)** | Floating `--sat-editor-popover-bg` + `--sat-shadow-lg` specular-rim palette. Instant local search across pages, headings, commands, and settings, plus quick actions (switch theme, copy page as Markdown). |
| **Signature Basalt Primitives** | **Product-native reading components** | (1) Wikilink-style **hover-peek** preview cards on internal doc links (static build-time summary manifest); (2) **Dual-polarity product frames** (Dark/Light synced with active theme polarity); (3) **Interactive Preview ↔ Source** toggle blocks for Markdown/DQL/Tasks/Frontmatter; (4) Tactile `<Kbd>` keycaps distinct from inline code and UI paths; (5) **Filterable Reference tables** with click-to-copy IDs. |
| **Page Archetypes** | **4 tailored layouts** | `start-here` (step timelines, OS tabs, Obsidian migration matrix), `guide` (product frame lead, Preview↔Source, shortcut strips), `reference` (in-page filter, sticky groups, `tabular-nums`, copyable tokens), `architecture` (theme-reactive SVG diagrams, benchmark stat cards, ADR links). |

### Product Visuals, Diagrams & AI-Era Ergonomics
| Area | Decision | Notes |
| --- | --- | --- |
| **Product Visuals** | **Dual-polarity capture pipeline** | Every `<ProductFrame>` pairs a `dark` (Basalt) + `light` (Alabaster) capture, framed in a recessed bezel with 1px hairline border, driven by a repeatable `agent:screenshot` capture script so screenshots stay fresh. |
| **Architecture Diagrams** | **Theme-reactive inline SVGs** | Styled directly with `--sat-*` tokens so diagrams recolor cleanly across all 11 themes (no raw Mermaid default styling or muddy PNGs). |
| **AI / Developer Surface** | **First-class Markdown + `llms.txt`** | Header `Copy page` (clean Markdown) + `Edit on GitHub` + section anchor copy; build-time generated `/llms.txt`, `/llms-full.txt`, and raw `.md` mirrors per route. |
| **Interactivity Boundary** | **High-utility, tiny JS only** | Ship `Cmd+K` palette, hover-peek cards, `<PreviewSource>` toggles, filterable Reference tables, and live theme switcher. Defer any heavy in-browser CodeMirror/WASM live sandbox. |

---

## 2. Rollout Plan

1. **Stage 1 — Foundation, Shell & Guardrails**
   - Reconcile/base on the 55-file `docs/update-docs-content` corpus.
   - Replace Docusaurus with Astro + MDX + Content Collections + Pagefind + Shiki (`--sat-syntax-*`).
   - Wire `packages/ui/src/styles/globals.css`, `typography.css`, `@workspace/theme/manifest`, and `@fontsource-variable/*`.
   - Build the Basalt workspace shell (scoped section top bar, recessed sidebar, breakout reading canvas, quiet scrollspy TOC, `Cmd+K` palette, live 11-theme switcher, hover-peek cards, View Transitions, `/llms.txt` + `Copy page`).
   - Add the machine guardrails (`scripts/checks/` + `bun run lint`).
2. **Stage 2 — Flagship Archetype Elevation**
   - Upgrade flagship pages across all 4 archetypes (`Start Here` / `Intro`, `Editor`, `Bases`, `Tasks`, `Themes & Appearance`, `Commands` / `Settings` / `Keybindings`, `Layers` / `Performance`) with `<ProductFrame>`, `<PreviewSource>`, `<Kbd>`, `<Steps>`, `<FilterTable>`, and theme-reactive SVG diagrams.
   - Capture dual-polarity (`dark` + `light`) product screenshots via `agent:screenshot`.
3. **Stage 3 — Visual Verification & Deploy**
   - Inspect built site screenshots across `dark` (Basalt), `light` (Alabaster), and `paper` (Paper) on desktop + mobile across all 4 archetypes.
   - Verify `bun run lint`, `astro check`, `bun run build:docs-web`, zero broken links, and Cloudflare Pages deploy readiness.

---

## 3. Guardrails Contract (wired in Stage 1)

- [ ] **Token & font gate**: `apps/docs-web/src/**` consumes `--sat-*` and `--sat-font-*`; raw hex/rgb/hsl color literals and hardcoded font families rejected.
- [ ] **No starter slop gate**: forbid leftover Infima/Docusaurus classes (`--ifm-*`, `hero--primary`, `theme-doc-*`) and unstyled generic boilerplate.
- [ ] **Lint & typecheck coverage**: remove blanket `apps/docs-web/**` ignore in `.oxlintrc.json` (or run dedicated docs lint + `astro check`).
- [ ] **Content & link hygiene gate**: strict Zod frontmatter schema (`title`, `description`, `archetype`, `order`), zero broken internal links, stale-architecture copy checks (e.g. banning `"React frontend"` claims).
- [ ] **Visual verification gate**: captured screenshots of built docs across `dark` (Basalt) + `light` (Alabaster) + `paper` (Paper), desktop + mobile, covering all 4 archetypes before shipping.
