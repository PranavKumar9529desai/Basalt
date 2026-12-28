# Basalt Landing Site (`apps/web`)

Standalone Astro + GSAP landing page for Basalt, built directly on Basalt's shipped `--sat-*` OKLCH token graph (`packages/theme` + `packages/ui/src/styles/globals.css`).

## Commands

```bash
bun run --cwd apps/web dev        # local dev server (http://localhost:4322)
bun run --cwd apps/web typecheck  # astro check
bun run --cwd apps/web build      # static production build -> dist/
bun run --cwd apps/web preview    # preview production build
bun run deploy:web                # build landing + docs and deploy to Cloudflare Pages
```

See [`docs/landing-page-design-spec.md`](../../docs/landing-page-design-spec.md) for the full design and motion specification.
