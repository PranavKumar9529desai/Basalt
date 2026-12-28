import { defineConfig } from "astro/config";
import mdx from "@astrojs/mdx";
import rehypeKbd from "./src/lib/rehype-kbd.mjs";
import { createBasaltShikiTheme } from "./src/lib/shiki-theme.mjs";

/**
 * Basalt syntax theme: Shiki's CSS-variable theme remapped directly onto the
 * shipped `--sat-syntax-*` tokens so code blocks recolor with every Basalt theme.
 */
export default defineConfig({
  site: "https://basalt-web.pages.dev",
  output: "static",
  trailingSlash: "never",
  build: {
    format: "file",
    assets: "_docs-astro",
  },
  integrations: [mdx()],
  markdown: {
    shikiConfig: {
      theme: createBasaltShikiTheme(),
      wrap: true,
      langAlias: {
        dql: "plaintext",
        tasks: "plaintext",
      },
    },
    rehypePlugins: [rehypeKbd],
  },
  vite: {
    server: {
      fs: {
        allow: ["../.."],
      },
    },
  },
});
