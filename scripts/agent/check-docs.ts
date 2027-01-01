/**
 * `check:agent-docs` — holds the agent docs to the catalog in both directions,
 * and (with `--bundle`) proves agent tools are absent from a release build.
 */

import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import {
  AGENT_TOOL_SENTINEL,
  AGENT_TOOLS,
  type AgentToolSpec,
} from "../../apps/desktop/src/renderer/shared/agent/catalog";

const ROOT = path.resolve(import.meta.dirname, "../..");
const README = path.join(ROOT, "scripts/agent/README.md");
const SKILL = path.join(ROOT, ".agents/skills/basalt-agent-tools/SKILL.md");
const DIST_RENDERER = path.join(ROOT, "apps/desktop/dist/renderer");
const MAX_DESCRIPTION = 240;

/** A documented row: `| \`name\` | runtime | yes|no | … |`. */
interface DocumentedRow {
  name: string;
  runtime: string;
  mutating: boolean;
}

function documentedRows(markdown: string): DocumentedRow[] {
  const rows: DocumentedRow[] = [];
  for (const line of markdown.split("\n")) {
    const match = /^\|\s*`([a-z_]+)`\s*\|\s*([a-z]+)\s*\|\s*(yes|no)\s*\|/.exec(line);
    if (match) {
      rows.push({ name: match[1]!, runtime: match[2]!, mutating: match[3] === "yes" });
    }
  }
  return rows;
}

function checkDescription(tool: AgentToolSpec, problems: string[]): void {
  if (tool.description.length > MAX_DESCRIPTION) {
    problems.push(
      `  "${tool.name}" description is ${tool.description.length} chars (max ${MAX_DESCRIPTION})`,
    );
  }
  const sentences = tool.description.split(/\.\s/).filter((part) => part.trim().length > 0);
  if (sentences.length < 3) {
    problems.push(`  "${tool.name}" description must say what, what it returns, and when not to use it`);
  }
  for (const banned of ["click", "querySelector", "selector", "eval"]) {
    if (tool.name.includes(banned)) {
      problems.push(`  "${tool.name}" uses a browser verb; tools address domain objects`);
    }
  }
}

function checkParity(): string[] {
  if (!existsSync(README)) return [`README missing: ${path.relative(ROOT, README)}`];
  const problems: string[] = [];
  const rows = documentedRows(readFileSync(README, "utf8"));
  const byName = new Map(rows.map((row) => [row.name, row]));

  if (rows.length === 0) {
    problems.push("  README catalog table is empty (expected rows of `| \\`tool_name\\` | runtime | no | … |`)");
  }

  for (const tool of AGENT_TOOLS) {
    const row = byName.get(tool.name);
    if (!row) {
      problems.push(`  README missing row for tool "${tool.name}"`);
    } else {
      // The columns are the contract an agent reads; names alone let them rot.
      if (row.runtime !== tool.runtime) {
        problems.push(`  "${tool.name}" README runtime "${row.runtime}" != catalog "${tool.runtime}"`);
      }
      if (row.mutating !== tool.mutating) {
        problems.push(`  "${tool.name}" README mutating "${row.mutating}" != catalog "${tool.mutating}"`);
      }
    }
    checkDescription(tool, problems);
  }

  for (const row of rows) {
    if (!AGENT_TOOLS.some((tool) => tool.name === row.name)) {
      problems.push(`  README documents unknown tool "${row.name}"`);
    }
  }
  if (!existsSync(SKILL)) {
    problems.push(`skill missing: ${path.relative(ROOT, SKILL)}`);
  } else {
    const skill = readFileSync(SKILL, "utf8");
    for (const tool of AGENT_TOOLS) {
      const mention = new RegExp(`(?<![A-Za-z0-9_])${tool.name}(?![A-Za-z0-9_])`);
      if (!mention.test(skill)) {
        problems.push(
          `  ${path.relative(ROOT, SKILL)} missing tool "${tool.name}" from the catalog contract`,
        );
      }
    }
    if (!skill.includes("scripts/agent/README.md")) {
      problems.push(
        `  ${path.relative(ROOT, SKILL)} must point at scripts/agent/README.md for the full contract`,
      );
    }
  }
  return problems;
}

/**
 * Both the install call and the tool bodies must be gone. Grepping only for the
 * global would pass while tool code shipped: tree-shaking drops an unused
 * assignment before it drops a reachable module, so the sentinel — a string
 * literal inside the catalog — is the signal that still works.
 */
function checkBundle(): string[] {
  if (!existsSync(DIST_RENDERER)) {
    return ["  no build at apps/desktop/dist/renderer — run: bun run build:renderer"];
  }
  const problems: string[] = [];
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".js")) files.push(full);
    }
  };
  walk(DIST_RENDERER);

  for (const file of files) {
    const contents = readFileSync(file, "utf8");
    for (const needle of [AGENT_TOOL_SENTINEL, "__basaltAgent"]) {
      if (contents.includes(needle)) {
        problems.push(
          `  ${needle} present in ${path.relative(ROOT, file)} — agent tools leaked into a release chunk`,
        );
      }
    }
  }
  return problems;
}

const withBundle = process.argv.includes("--bundle");
// A VITE_BENCH=1 build ships the tools on purpose: the bench binary is where
// they are measured. Only a release build has to prove they are absent.
const benchBuild = process.env.VITE_BENCH === "1";
const problems = [...checkParity(), ...(withBundle && !benchBuild ? checkBundle() : [])];

if (problems.length > 0) {
  console.error([`check:agent-docs: ${problems.length} problem(s)`, ...problems].join("\n"));
  process.exit(1);
}
console.log(
  `check:agent-docs: OK (${AGENT_TOOLS.length} tools documented${
    withBundle && !benchBuild ? ", release bundle clean" : ""
  })`,
);
