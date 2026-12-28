#!/usr/bin/env node
/**
 * Merge the docs static build into the landing deployment so both sites share
 * https://basalt-web.pages.dev (landing at `/`, docs at `/docs/*`).
 *
 * Docs assets are namespaced under `/_docs-astro/` and `/_docs/` by
 * `apps/docs-web/astro.config.mjs` and `apps/docs-web/public/_docs/` so they
 * cannot collide with the landing site's own assets.
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const webDist = path.join(root, "apps/web/dist");
const docsDist = path.join(root, "apps/docs-web/dist");
const SITE_URL = "https://basalt-web.pages.dev";
const SKIP_ROOT = new Set(["index.html", "_redirects"]);

function fail(message) {
  console.error(`merge-web-docs: ${message}`);
  process.exit(1);
}

function walk(dir, base = dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      walk(full, base, out);
    } else {
      out.push(path.relative(base, full));
    }
  }
  return out;
}

if (!existsSync(path.join(webDist, "index.html"))) {
  fail("apps/web/dist/index.html is missing; run the web build first");
}
if (!existsSync(docsDist)) {
  fail("apps/docs-web/dist is missing; run the docs-web build first");
}
if (existsSync(path.join(docsDist, "_astro"))) {
  fail("docs-web still emits root _astro assets; keep build.assets = \"_docs-astro\"");
}

for (const required of ["docs/intro.html", "llms.txt", "docs-meta.json", "_docs-astro", "_docs"]) {
  if (!existsSync(path.join(docsDist, required))) {
    fail(`docs-web build is missing expected output: ${required}`);
  }
}

let copied = 0;
for (const rel of walk(docsDist)) {
  if (SKIP_ROOT.has(rel)) continue;
  const src = path.join(docsDist, rel);
  const dest = path.join(webDist, rel);
  if (existsSync(dest)) {
    if (
      !statSync(dest).isFile() ||
      !readFileSync(dest).equals(readFileSync(src))
    ) {
      fail(`collision with an existing landing file: ${rel}`);
    }
    continue;
  }
  mkdirSync(path.dirname(dest), { recursive: true });
  copyFileSync(src, dest);
  copied += 1;
}

function escapeXml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

const docsPages = walk(path.join(webDist, "docs"))
  .filter((rel) => rel.endsWith(".html") && rel !== "404.html")
  .map((rel) => `${SITE_URL}/docs/${rel.slice(0, -".html".length).split(path.sep).join("/")}`);
const urls = [`${SITE_URL}/`, ...docsPages.sort()];
const sitemap = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...urls.map((url) => `  <url><loc>${escapeXml(url)}</loc></url>`),
  "</urlset>",
  "",
].join("\n");
writeFileSync(path.join(webDist, "sitemap.xml"), sitemap);

console.log(`merge-web-docs: merged ${copied} docs files into apps/web/dist`);
console.log(`merge-web-docs: wrote sitemap.xml with ${urls.length} URLs`);
