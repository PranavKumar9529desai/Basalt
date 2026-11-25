# Theme & typography tuning — work queue

State at tag `theme-working` + the two follow-ups (`1baf1552`, `c6d207e4`, and
the settings/picker round after them). Gates now cover 52 contrast pairs plus
3 depth pairs per theme (55 total); 0 below floor; 0 near-duplicates; type
roles enforced (arbitrary px, rem, raw numbers and Tailwind's named ramp all
rejected). Lint + tsc green; suite 3 failures are inherited from the in-flight
search migration (`search/store.test.ts`), not this work.

## Done

- [x] var() indirection, contrast/depth gates, shrink-only baseline (ADR-001)
- [x] seed palette engine, one ladder, 76 → 38 themes (ADR-001)
- [x] type roles + tracking, one prose scale, prose quality rules (ADR-009)
- [x] token contract: layers, alias-not-copy, dead tokens, literal colours (ADR-001)
- [x] preview card = real frame + ribbon at window scale, parity test (ADR-001)
- [x] in-app pass: Tailwind's named type ramp (272 sites) → roles; `accent.fill`
      split so brand colours survive contrast solving; surface chroma floors
      lowered so canvases are charcoal, not brown
- [x] settings rows wrap instead of squeezing the label column
- [x] generic `action` setting control + a real entry point for the theme picker
- [x] theme card scales to the viewport (fits an 820px window)

## Done after the first in-app pass

- [x] Vault splash (first-run): two "Open / Create" cards replaced by one
      launcher surface with two rows (icon tile, label, description, chevron) —
      hover changes the row fill and chevron, never the label colour (the old
      `group-hover:text-inverse` turned white text black on a dark card);
      hardcoded `#0d0e12` in the horizon silhouette replaced with the token, so
      light themes no longer get a black strip.

- [x] Canvas / drawing / graph / kanban / calendar use `accent.fill` for fills
      (selection rings, strokes, active pills, drop targets) and keep
      `accent.primary` for text. Literal-hex audit: canvas has 6 card colour
      presets, drawing has the Excalidraw palette, graph has `resolve()` fallbacks
      — all legitimate data, no theme leaks. Typography was already role-based
      (37/13/11/34/14 `sat-type-*` usages) because the lint rule forbids literals.

## Queue (next, in order)

1. **Screenshot matrix** (`scripts/platform/theme-matrix.mjs`): render the shell per
   theme at 2 sizes with the isolated-profile launcher used for the in-app pass,
   capture via CDP `Page.captureScreenshot`, write WebP + a markdown index, and
   fail `bun run lint` on drift against committed baselines. This is the visual
   gate that contrast math cannot provide.
2. [x] **`contrastLevel`** (Designed / Higher / Highest / Lower): the engine
   scales each text tier's distance from the canvas (pull 0.65…1.35); the
   renderer re-derives from the manifest seed and writes inline on `<html>`, so
   surfaces and accents keep the designed palette. Unit-tested in
   `settings/lib/contrast-level.test.ts`.
3. **Bundle Inter Variable + JetBrains Mono** with `@font-face` metric overrides
   (`ascent-override`/`size-adjust`) so macOS/Windows/Linux render identically;
   needs the packaging check (AGENTS §9) before landing.
4. **Remaining visual debt found in-app**: status bar is an 18px floating pill
   (by design, left as-is); settings descriptions sit under the label column
   (now wraps); no density scale; graph/canvas/excalidraw colours derived but
   never eyeballed.
5. **Inherited failure** (other agent's work): `search/store.test.ts` expects
   `search_files` for the quick switcher while the migration calls `suggest`.
   Fix in that stream, not here.

## How to resume

```bash
bun run dev                                   # app + vite on 1425
# isolated verifier (own vault/profile, CDP 9226) — see docs/agents/theme-tuning-queue.md
XDG_DATA_HOME=/tmp/bv/data XDG_CONFIG_HOME=/tmp/bv/config \
  VITE_DEV_SERVER_URL=http://127.0.0.1:1425 ./node_modules/.bin/electron \
  --remote-debugging-port=9226 --user-data-dir=/tmp/bv/profile apps/desktop
```

Verify with: `bun run lint`, `cd apps/desktop && bun run typecheck`, `bun run test`,
and the in-app screenshots (dark / light / gruvbox, picker, settings).
