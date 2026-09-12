# Tailwind v3 → v4 Migration Guide (Basalt)

> Status: **proposed** — no code changed yet.
> Scope: migrate `apps/tauri` (the CSS compiler) from Tailwind v3 to v4 so it
> matches `packages/ui` (already authored against v4).

## 1. Why migrate

Split-brain Tailwind versions:

| Package | tailwindcss | Role |
|---|---|---|
| `apps/tauri` | `"3.4"` | **compiles the app CSS** (vite/postcss) |
| `packages/ui` | `"^4.2.0"` | shadcn primitives, authored in **v4 syntax** |

v4-only class syntax is **silently dropped** by the v3 compiler (no error, no
rule emitted). Current breakage this causes:

- `calendar.tsx` — `size-(--cell-size)`, `rounded-(--cell-radius)`, `h-(--cell-size)`,
  `px-(--cell-size)`, `w-(--cell-size)`, `min-w-(--cell-size)`, `rounded-l-*`,
  `rounded-r-*` → **cell sizing/rounding collapse → the "ugly" calendar dock**
- `context-menu.tsx`, `dropdown-menu.tsx` — `max-h-(--available-height)`,
  `origin-(--transform-origin)` → menus lose max-height + animation origin
- `popover.tsx`, `tooltip.tsx` — `origin-(--transform-origin)` → animation origin
- `badge.tsx` — `ring-3` (v4-only width name) → focus ring silently dead

Patching individual classes back to v3 bracket form fixes today's symptom but
keeps the split-brain: **every future `bunx shadcn add …` re-installs v4 syntax
and re-breaks.** Aligning the compiler is the root fix — after migration the
five broken files above need **zero component edits**.

## 2. Compatibility assessment (verified 2026-09-13)

### 2.1 `packages/theme` — ✅ compatible as-is

`@workspace/theme` is a design-token pipeline:

```
tokens/*.json ── build.ts ──► themes/manifest.ts  (runtime theme list)
                          └─► packages/ui/src/styles/globals.css
```

`globals.css` is **pure CSS custom properties**: `:root` (`--sat-*` tokens) +
one `[data-theme="…"]` block per theme + a shadcn bridge alias block
(`--background: var(--sat-surface-1)` … `--border`, `--input`, `--ring`,
`--radius`, lines ~208–229). Contains **no** `@tailwind`, `@apply`, `@theme`,
`@layer`, or `@property` — version-agnostic plain CSS. **No changes needed.**

### 2.2 CSS bundle surface — small, clean

The app bundles exactly three CSS files (`apps/tauri/src/main.tsx`):

| File | Content | v4 impact |
|---|---|---|
| `src/App.css` | `@tailwind base/components/utilities` ×3 + tiny `:root`/`body` | **the only syntactic change** (`@import "tailwindcss"`) |
| `ui/src/styles/globals.css` | vanilla vars (see 2.1) | none |
| `ui/src/styles/editor.css` | plain `.cm-*` selectors with `var(--sat-*)` | none |

**No `@apply` anywhere** in the bundle → no `@reference` directive needed.

### 2.3 Runtime engine baseline — ✅

Tailwind v4 requires Safari 16.4+ / Chrome 111+ / Firefox 128+ (`@property`,
`color-mix()`, native cascade layers). Tauri renders with the system engine:

| Platform | Engine | Status |
|---|---|---|
| Linux | **webkit2gtk-4.1 2.52.6-1** (installed) | ✅ well above ~2.44 baseline |
| Windows | WebView2 (evergreen) | assumed ✅ |
| macOS | WKWebView ≥ Safari 16.4 | assumed ✅ (verify min OS) |

Do not ship this migration without confirming engine versions on every target
machine/CI (same rule as any Tauri webview-dependent feature).

### 2.4 Tooling — ✅

- Node **v26.8.2** ≥ 20 → `@tailwindcss/upgrade` will run.
- Build pipeline is plain Vite + PostCSS (`postcss.config.js`:
  `tailwindcss` + `autoprefixer`). No `postcss-import` → one less removal.

### 2.5 Plugins — ⚠️ the one real dependency hazard

`apps/tauri/tailwind.config.js` requires `tailwindcss-animate`, but the app
**does not declare it** — it resolves to **1.0.7** via monorepo hoisting from
`packages/ui`. v3-era `tailwindcss-animate` 1.0.7 is NOT v4-compatible. Fix on
migration (choose one):

- `tailwindcss-animate@^1.1.0` declared in **both** packages, or
- `tw-animate-css@^1.4.0` (already in `packages/ui`) declared in the app too,
  imported via `@import "tw-animate-css";` (v4-native; single-source parity).

### 2.6 Config surface

`tailwind.config.js` contains only: `content` (index.html, `src/**`,
`packages/editor/src/**`, `packages/ui/src/**`), a shadcn color bridge
(`border: "var(--border)"`, …), and the animate plugin. No `darkMode`, no
custom spacing/fonts → fully expressible in CSS-first form; **the file can be
deleted** after migration.

## 3. Step-by-step migration

### Step 0 — Branch + baseline

```bash
git checkout -b feat/tailwind-v4
bun run lint && bunx tsc --noEmit   # baseline must be green (or known-red)
```

### Step 1 — Dependencies (`apps/tauri`)

```bash
cd apps/tauri
bun add -d tailwindcss@^4.2.0 @tailwindcss/vite tw-animate-css
bun remove -d tailwindcss autoprefixer   # v4 prefixes itself; animate re-added below or dropped
```

> `@tailwindcss/vite` chosen over `@tailwindcss/postcss`: the app is Vite-based,
> and the Vite plugin is faster (native oxide) — recommended by the upgrade
> guide for Vite projects.
>
> ⚠️ `apps/tauri/package.json` and `bun.lock` are on the **user WIP no-touch
> list** — merge/resolve WIP first, or get an explicit carve-out before this step.

### Step 2 — Wire the Vite plugin

`apps/tauri/vite.config.ts`:

```ts
import tailwindcss from "@tailwindcss/vite";

plugins: [
  tailwindcss(),          // before react()
  TanStackRouterVite(),
  react({ … }),
  wasm(),
],
```

### Step 3 — Replace the CSS entry (`src/App.css`)

```css
/* before */
@tailwind base;
@tailwind components;
@tailwind utilities;

/* after */
@import "tailwindcss";
@import "tw-animate-css";          /* only if tw-animate-css is used */
```

Keep the existing `:root` / `body` rules below it.

### Step 4 — Port the config to CSS (monorepo-aware)

Append to `App.css` (or a new `src/theme.css` imported first):

```css
/* v4 auto-detects sources, but NOT other workspace packages — declare them */
@source "../../packages/ui/src";
@source "../packages/editor/src";

/* shadcn color bridge (was tailwind.config.js theme.extend.colors) */
@theme inline {
  --color-border: var(--border);
  --color-input: var(--input);
  --color-ring: var(--ring);
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-secondary: var(--secondary);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-destructive: var(--destructive);
  --color-destructive-foreground: var(--destructive-foreground);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-popover: var(--popover);
  --color-popover-foreground: var(--popover-foreground);
  --color-card: var(--card);
  --color-card-foreground: var(--card-foreground);
}
```

> `@source` is the v4 replacement for the old `content` globs. The current
> config scans `../../packages/ui/src` and `packages/editor/src` explicitly;
> without `@source` those utilities silently stop compiling. `index.html` and
> `src/**` are auto-detected.
>
> The `--border` etc. bridge vars are defined in `globals.css` `:root`
> (theme-package generated) — no change needed there.

### Step 5 — Delete the old config + shrink PostCSS

```bash
rm apps/tauri/tailwind.config.js
```

If anything still needs PostCSS (check `vitest.config.ts` CSS handling), a
v4 `postcss.config.js` is:

```js
export default { plugins: { "@tailwindcss/postcss": {} } };
```

Otherwise delete `postcss.config.js` entirely (vite plugin owns CSS).

### Step 6 — Run the upgrade tool for mechanical renames

```bash
npx @tailwindcss/upgrade
```

This converts deprecations repo-wide (Node ≥ 20, confirmed). Known surface in
this repo (from 2026-09-13 audit):

- `outline-none` → `outline-hidden` — ~12 hits (`AssetsView`, `SearchModal`,
  `SettingsSearch`, `HotkeysSection`, `CanvasView`, inputs, kanban, tasks…)
- `flex-shrink-0` → `shrink-0` — ~12 hits (settings, export, tasks…)
- `!w-3` / `!h-3` (GhostCardNode) → `w-3!` / `h-3!` (trailing important)
- bare `rounded` (AssetsView, LinkNode) — value-stable in v4 (0.25rem), keep
- `shadow-sm` / `ring` (bare) — audit, probably none

⚠️ The tool scans the **whole repo** — it will touch `packages/editor`
(user WIP) and other excluded paths. Run it, then restore excluded dirs:
`git checkout -- packages/editor apps/tauri/src/features/kanban …`, or apply
the rename list with scoped edits instead.

### Step 7 — Verify (do not skip)

```bash
cd .. && bun run lint
cd apps/tauri && bunx tsc --noEmit
cd .. && bun run build             # prod CSS output
```

Then confirm in the built CSS:

```bash
grep -c '--cell-size' dist/assets/*.css   # calendar geometry utilities exist
```

## 4. Post-migration visual audit

| Check | What changed | Pass = |
|---|---|---|
| Calendar dock | cell size/rounding render again | grid symmetric, selected-day pill rounded |
| Badge focus ring | `ring-3` compiles | focus shows 3px ring |
| Popover/dropdown/tooltip/context-menu | `origin-*`, `max-h-*` compile | menus cap height, animate from correct origin |
| Borders | default border color `gray-200` → `currentColor` | no borderless-input regressions (repo uses explicit `border-[var(--sat-*)]` — expected clean) |
| Rings | default 3px → 1px, `blue-500` → `currentColor` | focus rings still visible (explicit `ring-[var(--sat-focus-ring)]` — expected clean) |
| Preflight | placeholder = 50% text, `hidden` beats display, `dialog` margin reset, button `cursor: default` | no visible regressions |
| `space-y-*` / `divide-y-*` | selector rework | Ribbon spacing unchanged |
| Hover | gated to hover-capable devices | desktop unaffected |
| Grid/object arbitrary values | commas → underscores | `grid-cols-[…]` with commas (none found) |

## 5. Rollback

Migration lives on its own branch; `packages/ui` and `packages/theme` are
untouched by Step 1–5 (only `apps/tauri` + mechanical renames). Revert =
checkout the pre-migration branch.

## 6. Open items / decisions

1. **WIP carve-out**: Steps 1 touches `apps/tauri/package.json` + `bun.lock`
   (user WIP). Need them merged/resolved or explicitly allowed.
2. **Anim plugin**: `tw-animate-css` vs `tailwindcss-animate@^1.1.0` — pick one,
   declare in both packages; currently the app rides an undeclared hoist (1.0.7).
3. **Upgrade tool vs editor WIP**: decide scope of mechanical renames.
4. **Engine pinning**: record WebKitGTK ≥ ~2.44 as the Linux floor; verify other
   machines/CI before release.
5. **Follow-up (separate task, original ask)**: rewrite `CalendarDock.tsx` to
   use plain `<Calendar>` (drop dots) — after migration, the calendar renders
   correctly and the dot-wrapper can be deleted cleanly.