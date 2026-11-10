# docs-web

Basalt docs site — [Docusaurus 3](https://docusaurus.io/). Root bun workspace
member (`apps/*`): the root `bun.lock` is authoritative, never add an orphan
lockfile here.

## Commands

```bash
bun run --cwd apps/docs-web start    # dev server
bun run build:docs-web               # static build → apps/docs-web/build
bun run deploy:docs-web              # build + deploy to Cloudflare Pages
bun run --cwd apps/docs-web serve    # preview the build locally
```

## Deploy

Cloudflare Pages — root directory `apps/docs-web`, build command `bun run build`,
output `build`.

Content lives in [`docs/`](./docs) (Markdown/MDX); navigation in
[`sidebars.ts`](./sidebars.ts).
