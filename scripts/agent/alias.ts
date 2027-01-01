/**
 * `@agent/*` import alias for scratch probes.
 *
 * Scratch scripts live outside the worktree, so relative/absolute worktree
 * paths leak between machines and checkouts. `agent:run` resolves `@agent/*`
 * to the canonical `scripts/agent/*` modules and rewrites the scratch file to
 * a short-lived sidecar in its own directory (keeping relative imports and
 * Node/Bun module resolution intact). The alias maps to absolute file URLs so
 * imports such as `@agent/session` share the runner's module instance.
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const AGENT_DIR = path.dirname(fileURLToPath(import.meta.url));

const AGENT_SPECIFIER = /^@agent\/(.+)$/;
const IMPORT_WITH_STRING =
  /((?:from\s+|import\s*\(\s*|import\s+|require\s*\(\s*)["'])(@agent\/[^"']+)(["'])/g;

export interface RewriteResult {
  code: string;
  changed: boolean;
  rewritten: Record<string, string>;
}

/** Resolve one `@agent/<name>` specifier to an absolute file URL. */
export function resolveAgentSpecifier(
  specifier: string,
  agentDir: string = AGENT_DIR,
): string {
  const match = AGENT_SPECIFIER.exec(specifier);
  if (!match) throw new Error(`not an @agent/* specifier: ${specifier}`);
  const relative = match[1]!;
  const normalized = path.posix.normalize(relative);
  if (
    normalized === ".." ||
    normalized.startsWith("../") ||
    normalized.startsWith("/") ||
    normalized.includes("\\")
  ) {
    throw new Error(`@agent/* specifier escapes scripts/agent: ${specifier}`);
  }
  const base = path.join(agentDir, ...normalized.split("/"));
  const fileCandidates = [
    base,
    `${base}.ts`,
    `${base}.mts`,
    `${base}.js`,
    `${base}.mjs`,
    path.join(base, "index.ts"),
    path.join(base, "index.js"),
  ];
  for (const candidate of fileCandidates) {
    if (existsSync(candidate)) {
      return pathToFileURL(candidate).href;
    }
  }
  throw new Error(
    `cannot resolve ${specifier}; tried ${path.relative(process.cwd(), base)} and TypeScript/JavaScript extensions`,
  );
}

/** Rewrite every static/dynamic/require `@agent/*` import in source text. */
export function rewriteAgentImports(
  source: string,
  agentDir: string = AGENT_DIR,
): RewriteResult {
  const rewritten: Record<string, string> = {};
  const code = source.replace(
    IMPORT_WITH_STRING,
    (full, prefix: string, specifier: string, suffix: string) => {
      let resolved = rewritten[specifier];
      if (!resolved) {
        resolved = resolveAgentSpecifier(specifier, agentDir);
        rewritten[specifier] = resolved;
      }
      return `${prefix}${resolved}${suffix}`;
    },
  );
  return { code, changed: Object.keys(rewritten).length > 0, rewritten };
}

/**
 * Import a scratch script with `@agent/*` resolution enabled. When aliases are
 * present the rewritten module is materialized beside the original so relative
 * imports still resolve from the scratch directory, then removed after load.
 */
export async function importWithAgentAlias(
  targetPath: string,
  options: { agentDir?: string; keepSidecar?: boolean } = {},
): Promise<unknown> {
  const absolute = path.resolve(targetPath);
  const source = readFileSync(absolute, "utf8");
  const { code, changed } = rewriteAgentImports(source, options.agentDir);
  if (!changed) {
    return import(pathToFileURL(absolute).href);
  }
  const extension = path.extname(absolute) || ".ts";
  const sidecar = path.join(
    path.dirname(absolute),
    `.${path.basename(absolute, extension)}.agent-resolved-${process.pid}${extension}`,
  );
  writeFileSync(sidecar, code, "utf8");
  try {
    return await import(pathToFileURL(sidecar).href);
  } finally {
    if (options.keepSidecar !== true) rmSync(sidecar, { force: true });
  }
}
