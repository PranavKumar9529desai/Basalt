import { defineConfig } from "astro/config";
import mdx from "@astrojs/mdx";
import { createCssVariablesTheme } from "shiki";
import rehypeKbd from "./src/lib/rehype-kbd.mjs";

/**
 * Basalt syntax theme: Shiki's CSS-variable theme remapped directly onto the
 * shipped `--sat-syntax-*` tokens so code blocks recolor with every Basalt theme.
 */
function createBasaltShikiTheme() {
  const theme = createCssVariablesTheme({
    name: "basalt-sat",
    variablePrefix: "--sat-syntax-",
    variableDefaults: false,
    fontStyle: true,
  });

  const replacements = new Map([
    ["--sat-syntax-foreground", "--sat-text-primary"],
    ["--sat-syntax-background", "--sat-editor-code-bg"],
    ["--sat-syntax-token-keyword", "--sat-syntax-keyword"],
    ["--sat-syntax-token-string", "--sat-syntax-string"],
    ["--sat-syntax-token-string-expression", "--sat-syntax-string"],
    ["--sat-syntax-token-comment", "--sat-syntax-comment"],
    ["--sat-syntax-token-constant", "--sat-syntax-number"],
    ["--sat-syntax-token-parameter", "--sat-syntax-variable"],
    ["--sat-syntax-token-function", "--sat-syntax-function"],
    ["--sat-syntax-token-punctuation", "--sat-syntax-operator"],
    ["--sat-syntax-token-link", "--sat-syntax-link"],
    ["--sat-syntax-token-inserted", "--sat-syntax-inserted"],
    ["--sat-syntax-token-deleted", "--sat-syntax-deleted"],
    ["--sat-syntax-token-changed", "--sat-syntax-changed"],
  ]);

  const remap = (value) => {
    let out = value;
    for (const [from, to] of replacements) {
      out = out.replaceAll(`var(${from})`, `var(${to})`);
    }
    return out;
  };

  theme.colors = Object.fromEntries(
    Object.entries(theme.colors).map(([key, value]) => [key, remap(value)]),
  );

  const tokenColors = [];
  for (const rule of theme.tokenColors ?? []) {
    const scopes = Array.isArray(rule.scope)
      ? rule.scope
      : rule.scope
        ? [rule.scope]
        : [];
    const foreground = rule.settings?.foreground
      ? remap(rule.settings.foreground)
      : undefined;
    const settings = { ...rule.settings, ...(foreground ? { foreground } : {}) };

    if (foreground === "var(--sat-syntax-function)") {
      const typeScopes = new Set([
        "entity.name.type",
        "entity.other.inherited-class",
        "support.type",
        "support.class",
      ]);
      const kept = scopes.filter((scope) => !typeScopes.has(scope));
      if (kept.length > 0) tokenColors.push({ ...rule, scope: kept, settings });
      tokenColors.push({
        scope: [...typeScopes],
        settings: { foreground: "var(--sat-syntax-type)" },
      });
      continue;
    }

    if (foreground === "var(--sat-syntax-number)") {
      const variableScopes = new Set([
        "variable.other.object",
        "variable.other.class",
        "variable.other.constant",
        "variable.language.this",
      ]);
      const kept = scopes.filter((scope) => !variableScopes.has(scope));
      if (kept.length > 0) tokenColors.push({ ...rule, scope: kept, settings });
      tokenColors.push({
        scope: [...variableScopes, "variable", "variable.other", "entity.name.variable"],
        settings: { foreground: "var(--sat-syntax-variable)" },
      });
      continue;
    }

    tokenColors.push({ ...rule, settings });
  }

  tokenColors.push({
    scope: ["keyword.operator", "meta.brace", "storage.type.operator"],
    settings: { foreground: "var(--sat-syntax-operator)" },
  });

  theme.tokenColors = tokenColors;
  return theme;
}

export default defineConfig({
  site: "https://basalt-docs-83p.pages.dev",
  output: "static",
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
