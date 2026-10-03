# Website

Basalt docs site — [Docusaurus 3](https://docusaurus.io/). Root bun workspace
member: the root `bun.lock` is authoritative, never add an orphan lockfile here.

## Commands

```bash
bun run --cwd website start    # dev server
bun run build:website          # static build → website/build
bun run deploy:website         # build + deploy to Cloudflare Pages
bun run --cwd website serve    # preview the build locally
```

## Deploy

Cloudflare Pages — root directory `website`, build command `bun run build`,
output `build`.

Decisions, IA, and open questions live in
[`docs/basalt-docs-website-handoff.md`](../docs/basalt-docs-website-handoff.md).
