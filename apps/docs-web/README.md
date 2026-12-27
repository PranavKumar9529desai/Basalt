# docs-web

Basalt docs site — Astro 5 + MDX + Content Collections + Pagefind, built on
Basalt's own `--sat-*` token graph and 11-theme engine. Root bun workspace
member (`apps/*`): the root `bun.lock` is authoritative, never add an orphan
lockfile here.

## Commands

```bash
bun run --cwd apps/docs-web dev      # Astro dev server
bun run build:docs-web               # static build + Pagefind index → apps/docs-web/dist
bun run --cwd apps/docs-web preview  # preview the built site
bun run --cwd apps/docs-web typecheck # astro check
bun run deploy:docs-web              # build + deploy to Cloudflare Pages
```

## Deploy

Cloudflare Pages — root directory `apps/docs-web`, build command
`bun run build`, output `dist`.

Content lives in [`src/content/docs/`](./src/content/docs) (Markdown/MDX with
strict frontmatter: `title`, `description`, `section`, `archetype`, `order`,
`group`). Search is indexed after build by Pagefind; `/docs/<slug>.md`,
`/llms.txt`, `/llms-full.txt` and `/docs-meta.json` are generated at build time.
