# Tailwind v3 → v4 Migration Guide (Basalt)

> Status: **complete on `feat/tailwind-v4`** — verified 2026-09-13:
> `bunx tsc --noEmit` clean, `bun run lint` clean, prod vite build green,
> built-CSS markers confirmed (calendar geometry, tw-animate keyframes,
> `ring-3`, important-suffix utilities).
> Scope: `apps/tauri` (CSS compiler) now runs Tailwind v4, matching
> `packages/ui` (already authored against v4).

## 1. Why migrate

Split-brain Tailwind versions:

| Package       | tailwindcss | Role                                         |
| ------------- | ----------- | -------------------------------------------- |
| `apps/tauri`  | `"3.4"`     | **compiles the app CSS** (vite/postcss)      |
| `packages/ui` | `"^4.2.0"`  | shadcn primitives, authored in **v4 syntax** |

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

The app bundles CSS from four files (`apps/tauri/src/main.tsx` + `features/drawing`):

| File                                  | Content                                                        | v4 impact                                                         |
| ------------------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------- |
| `src/App.css`                         | `@tailwind base/components/utilities` ×3 + tiny `:root`/`body` | rewritten (`@import "tailwindcss"` + `@theme inline` + `@source`) |
| `ui/src/styles/globals.css`           | vanilla vars (see 2.1)                                         | none                                                              |
| `ui/src/styles/editor.css`            | plain `.cm-*` selectors with `var(--sat-*)`                    | none                                                              |
| `features/drawing/drawing-chrome.css` | plain vanilla CSS                                              | none                                                              |

**No `@apply` anywhere** in the bundle → no `@reference` directive needed.

### 2.3 Runtime engine baseline — ✅

Tailwind v4 requires Safari 16.4+ / Chrome 111+ / Firefox 128+ (`@property`,
`color-mix()`, native cascade layers). Tauri renders with the system engine:

| Platform | Engine                                  | Status                       |
| -------- | --------------------------------------- | ---------------------------- |
| Linux    | **webkit2gtk-4.1 2.52.6-1** (installed) | ✅ well above ~2.44 baseline |
| Windows  | WebView2 (evergreen)                    | assumed ✅                   |
| macOS    | WKWebView ≥ Safari 16.4                 | assumed ✅ (verify min OS)   |

Do not ship this migration without confirming engine versions on every target
machine/CI (same rule as any Tauri webview-dependent feature).

### 2.4 Tooling — ✅

- Node **v26.8.2** ≥ 20 → upgrade tooling runs.
- **`@tailwindcss/vite` chosen over PostCSS** (faster native oxide, the Vite
  plugin is the v4-recommended path). `postcss.config.js` deleted from both
  `apps/tauri` and `packages/ui`; `autoprefixer` + `postcss` removed from those
  manifests (v4 self-prefixes; vitest processes no CSS).
- `@tailwindcss/cli` is **no longer bundled** into `tailwindcss` 4.x — it is a
  separate `@tailwindcss/cli` package (used here only for isolated probing).

### 2.5 Plugins — resolved: `tw-animate-css`

`apps/tauri/tailwind.config.js` required `tailwindcss-animate`, which the app
**did not declare** — it resolved to **1.0.7** via monorepo hoisting from
`packages/ui`. v3-era `tailwindcss-animate` 1.0.7 is NOT v4-compatible (peer
`>=3.0.0`; no `@layer`/`@theme` handling).

**Decision: `tw-animate-css@^1.4.0`** (v4-native) in the shared catalog,
declared in both `apps/tauri` and `packages/ui`, imported via
`@import "tw-animate-css";` in App.css. 35+ usages of `animate-in/out`,
`fade-in-0`, `zoom-in-95`, `slide-in-from-*` depend on it. Verified in the
built CSS: `@keyframes enter` + `@keyframes exit` emitted.

### 2.6 Config surface — 4 files deleted

`apps/tauri/{tailwind.config.js, postcss.config.js}` +
`packages/ui/{tailwind.config.ts, postcss.config.js}`.

The v3 configs held only: `content` globs, the shadcn color bridge
(`border: "var(--border)"`, …), a `borderRadius` extend (`--radius-sm/md/lg`),
and the animate plugin. All expressible in CSS-first form:

- color bridge → `@theme inline` in App.css
- radius extend → `--radius-sm/md/lg` computed from `var(--radius)` in the
  same `@theme inline` block
- animate plugin → `@import "tw-animate-css"`
- content globs → `@source` (see Step 4 — with a caveat)

## 3. Step-by-step migration (as executed)

### Step 0 — Branch + baseline

```bash
git checkout -b feat/tailwind-v4
bun run lint && bunx tsc --noEmit   # baseline 3 known-red (side-dock branch); resolved by later commits
```

### Step 1 — Catalog protocol (anti-drift)

Root `package.json` `catalogs.default` pins the Tailwind engine so no package
can drift:

```json
"catalogs": { "default": {
  "tailwindcss": "4.3.3",
  "@tailwindcss/vite": "^4.2.0",
  "tw-animate-css": "^1.4.0"
}}
```

- **`tailwindcss` pinned exact** (`4.3.3`): the hoisted engine version drives
  CLI/IDE resolution and CSS output — determinism.
- `@tailwindcss/vite` range `^4.2.0`: its internal `@tailwindcss/node` pins the
  compile engine independently (nested exact version).
- Both packages' manifests reference `"catalog:default"` for all three deps,
  so a catalog bump upgrades the whole monorepo atomically.
- `bun install` result: single hoisted `tailwindcss@4.3.3`; zero
  `tailwindcss-animate`/`autoprefixer` entries in `bun.lock`.

> ⚠️ `bunx <pkg>` writes to `bun.lock` (observed: 193-line churn). For one-off
> tool runs outside the manifests, install into a scratch dir (`/tmp`) instead.

### Step 2 — Wire the Vite plugin

`apps/tauri/vite.config.ts`:

```ts
import tailwindcss from "@tailwindcss/vite";

plugins: [
  resolveTailwindSources(),   // see Step 4 — MUST run before tailwindcss()
  tailwindcss(),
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
@import "tw-animate-css"; /* tw-animate-css keyframes + utilities */
```

Keep the existing `:root` / `body` rules below it (wired to `--sat-*` tokens).

### Step 4 — Port the config to CSS (monorepo-aware) + the `@source` fix

```css
/* v4 auto-detects sources from the CSS file's dir — NOT other workspace packages */
@source "../../packages/ui/src";
@source "../../packages/editor/src";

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
  --radius-sm: calc(var(--radius) - 4px);
  --radius-md: calc(var(--radius) - 2px);
  --radius-lg: var(--radius);
}
```

**`@source` path resolution — verified quirk (2026-09-13):** relative
`@source` strings are **silently dropped** by the compiler. Empirically on
4.2.0 and 4.3.3 (CLI and Vite plugin): `@source "../../packages/ui/src"` from a
CSS file in `apps/tauri/src` produces **zero** ui-package utilities — the
compiler resolves relative sources against a base that is neither the CSS
dir nor the Vite root, and drops the source instead of erroring. Only
**absolute paths** compile reliably.

Portable fix — a tiny Vite plugin that rewrites root-relative `@source` lines
to absolute before the Tailwind plugin sees them (in `vite.config.ts`):

```ts
function resolveTailwindSources(): Plugin {
  let root = "";
  return {
    name: "resolve-tailwind-sources",
    enforce: "pre",
    configResolved(config) {
      root = config.root;
    },
    transform(code, id) {
      if (!/\.[cm]?css($|\?)/.test(id) || !code.includes("@source")) return;
      return code.replace(/@source\s+"([^"]+)"/g, (match, p) =>
        /\//.test(p) && !p.startsWith("/")
          ? `@source "${path.resolve(root, p).split(path.sep).join("/")}"`
          : match,
      );
    },
  };
}
```

Paths in `App.css` are written relative to the **Vite root** (`apps/tauri`):
`@source "../../packages/ui/src"` (from `apps/tauri`, `../../packages/…` =
repo root) — the plugin turns that into the absolute form the compiler
accepts. Verification in built CSS: `cell-size` utilities present.

> `packages/editor/src` currently contains **no Tailwind utilities** (its
> widgets are `.cm-*` custom CSS via `editor.css`) — the `@source` line is
> harmless future-proofing and was verified non-breaking.

### Step 5 — Delete old configs + shrink manifests

```bash
rm apps/tauri/tailwind.config.js apps/tauri/postcss.config.js \
   packages/ui/tailwind.config.ts packages/ui/postcss.config.js
```

Manifest deltas (both packages): drop `autoprefixer`/`postcss`
(`tailwindcss-animate` no longer anywhere); switch `tailwindcss`,
`@tailwindcss/vite`, `tw-animate-css` to `catalog:default`.

### Step 6 — Mechanical renames (scoped, manual — upgrade tool NOT used)

`npx @tailwindcss/upgrade` scans the whole repo and would have swept
concurrent WIP; the rename set is small enough to apply scoped. Executed
token-boundary renames (class-string contexts only):

| Pattern                                            | Count | Notes                                                                                          |
| -------------------------------------------------- | ----- | ---------------------------------------------------------------------------------------------- |
| `outline-none` → `outline-hidden`                  | 36    | v4 `outline-none` = `outline-style:none` (a11y-unsafe); `outline-hidden` preserves v3 behavior |
| `flex-shrink-0` → `shrink-0`                       | 11    | v4 dropped the `flex-` prefix                                                                  |
| `rounded-sm` → `rounded-xs`                        | 8     | v4 `rounded-sm` = 4px; `rounded-xs` = 2px = v3 `rounded-sm`                                    |
| `!w-3` → `w-3!` etc. (important prefix → trailing) | 56    | includes template-literal `className={\`…\${…}\`}` forms (`CardHandles.tsx` `!w-3.5`)          |

Important-prefix rewriting must be **context-locked to quoted strings inside
`className=` spans** — a naive `!` sweep converts logical-NOT operators
(`!isOpen` → `isOpen!`) and corrupts TS (observed, reverted). Non-class
`!`-tokens (`!important` CSS, `![[wikilink]]`, dialog prose) were left alone.

### Step 7 — Verify (results)

```bash
bun run lint                              # ✅ clean
bunx tsc --noEmit                         # apps/tauri ✅ 0 errors
bunx vite build                           # apps/tauri ✅ green
```

Built-CSS marker checks (`dist/assets/index-*.css`):

```bash
grep -c 'cell-size'  …   # 1   calendar geometry utilities (was 0 pre-fix)
grep -c 'zoom-in-95' …   # 1   tw-animate utility
grep -c 'animate-in' …   # 1   tw-animate utility
grep '@keyframes …'      # enter exit spin
grep -c 'ring-3'     …   # 1   badge focus ring now compiles (v4-only name)
grep -c 'outline-hidden' …  # 1
grep -c 'shrink-0'    …   # 1
grep -c 'rounded-xs'  …   # 1
# important-suffix selectors: .border-2\! .opacity-0\! .group-hover\:opacity-100\!
```

## 4. Post-migration visual audit

| Check                                 | What changed                                                                                    | Pass =                                                                                        |
| ------------------------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Calendar dock                         | cell size/rounding render again                                                                 | grid symmetric, selected-day pill rounded                                                     |
| Badge focus ring                      | `ring-3` compiles                                                                               | focus shows 3px ring                                                                          |
| Popover/dropdown/tooltip/context-menu | `origin-*`, `max-h-*` compile                                                                   | menus cap height, animate from correct origin                                                 |
| Borders                               | default border color `gray-200` → `currentColor`                                                | no borderless-input regressions (repo uses explicit `border-[var(--sat-*)]` — expected clean) |
| Rings                                 | default 3px → 1px, `blue-500` → `currentColor`                                                  | focus rings still visible (explicit `ring-[var(--sat-focus-ring)]` — expected clean)          |
| Preflight                             | placeholder = 50% text, `hidden` beats display, `dialog` margin reset, button `cursor: default` | no visible regressions                                                                        |
| `space-y-*` / `divide-y-*`            | selector rework                                                                                 | Ribbon spacing unchanged                                                                      |
| Hover                                 | gated to hover-capable devices                                                                  | desktop unaffected                                                                            |
| Grid/object arbitrary values          | commas → underscores                                                                            | `grid-cols-[…]` with commas (none found)                                                      |

## 5. Rollback

Migration lives on its own branch; `packages/theme` untouched; `packages/ui`
touched only by mechanical renames. Revert = checkout the pre-migration branch.

## 6. Open items / decisions

1. ✅ **WIP carve-out**: side-dock WIP committed (`11dccd3`) before the sweep —
   no untracked-file conflicts remained.
2. ✅ **Anim plugin**: `tw-animate-css` chosen; in the catalog, both packages.
3. ✅ **Rename scope**: scoped manual sweep (Step 6); three concurrently-edited
   test files (`public-api.test.ts`, `task-query-instructions.test.ts`,
   `task-query-parser.test.ts`) excluded and intentionally untouched.
4. ⏳ **Engine pinning**: record WebKitGTK ≥ ~2.44 as the Linux floor; verify
   other machines/CI before release.
5. 🔀 **Follow-up (separate task, original ask)**: rewrite `CalendarDock.tsx` to
   use plain `<Calendar>` (drop dots) — the calendar now renders correctly and
   the dot-wrapper can be deleted cleanly.
