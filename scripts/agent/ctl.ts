#!/usr/bin/env bun
/**
 * `agent:doctor | list | call` — the CLI door onto the renderer tool registry.
 * Agents use this instead of writing CDP: exit 0 usable, 1 tool failure, 2 env not ready.
 */
import { connect, resolvePort, type Cdp } from "./cdp";
import {
  AGENT_REGISTRY_KEY,
  type AgentToolSpec,
} from "../../apps/desktop/src/renderer/shared/agent/catalog";

/** What the live registry reports about itself. */
interface RegistryInfo {
  version: string;
  build: string;
  mutate: boolean;
  tools: AgentToolSpec[];
}

function arg(name: string, fallback?: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  const value = process.argv[index + 1];
  return value && !value.startsWith("--") ? value : fallback;
}

function flag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

function port(): number {
  return resolvePort(Number(arg("port", process.env.BASALT_CDP_PORT)) || undefined);
}

type RegistryState =
  | { state: "present"; info: RegistryInfo }
  | { state: "absent" }
  | { state: "error"; reason: string };

/** Read the registry handle, tolerating three distinct failure states. */
async function readRegistry(cdp: Cdp): Promise<RegistryState> {
  const probe = `(() => {
    const registry = window["${AGENT_REGISTRY_KEY}"];
    if (!registry) return { state: "absent" };
    if (typeof registry.list !== "function" || typeof registry.call !== "function") {
      return { state: "error", reason: "handle present but not a registry" };
    }
    return {
      state: "present",
      info: {
        version: String(registry.version ?? "unknown"),
        build: String(registry.build ?? "unknown"),
        mutate: registry.mutate === true,
        tools: registry.list(),
      },
    };
  })()`;
  try {
    return (await cdp.evaluate(probe, { timeoutMs: 5_000 })) as RegistryState;
  } catch (error) {
    // A Vite full reload destroys the execution context mid-evaluate.
    return {
      state: "error",
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * The install runs from a gated dynamic import after the first React paint, so
 * for a moment after launch the handle legitimately does not exist. Reporting
 * "release build" then is a false verdict that sends an agent hunting a missing
 * gate that is in fact there — wait it out before concluding.
 */
async function waitForRegistry(cdp: Cdp, timeoutMs = 8_000): Promise<RegistryState> {
  const deadline = Date.now() + timeoutMs;
  let last = await readRegistry(cdp);
  while (last.state === "absent" && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 400));
    last = await readRegistry(cdp);
  }
  return last;
}

async function doctor(): Promise<number> {
  const cdpPort = port();
  const lines: string[] = [];
  const red: string[] = [];

  lines.push(`port          ${cdpPort}`);

  let cdp: Cdp | null = null;
  try {
    cdp = await connect({ port: cdpPort, waitMs: 1_500 });
    lines.push(`app           running (target ${cdp.target.id || "?"} ${cdp.target.url})`);
  } catch (error) {
    red.push(`app           not reachable — run: bun run dev`);
    lines.push(`verdict       unusable (${error instanceof Error ? error.message : String(error)})`);
    console.log(lines.join("\n"));
    return 2;
  }

  try {
    const registry = await waitForRegistry(cdp);
    if (registry.state === "present") {
      const count = registry.info.tools.length;
      lines.push(`registry      present (${registry.info.version})`);
      lines.push(`build         ${registry.info.build}`);
      lines.push(`tools         ${count}`);
      lines.push(`mutate        ${registry.info.mutate ? "enabled" : "disabled (read-only)"}`);
      if (count === 0) red.push("tools         0 tools registered");
    } else if (registry.state === "absent") {
      red.push(
        "registry      absent — this build has no agent tools (release build, or the install gate did not run)",
      );
    } else {
      red.push(`registry      ${registry.reason}`);
    }
  } finally {
    cdp.close();
  }

  if (red.length > 0) {
    lines.push(...red);
    lines.push("verdict       unusable");
    console.log(lines.join("\n"));
    return 2;
  }
  lines.push("verdict       usable");
  console.log(lines.join("\n"));
  return 0;
}

function formatRow(tool: AgentToolSpec): string {
  const tags = [
    tool.runtime ?? "renderer",
    tool.annotations?.readOnlyHint ? "read" : "write",
    tool.annotations?.consequentialHint ? "consequential" : "",
  ]
    .filter(Boolean)
    .join(",");
  return `  ${tool.name.padEnd(18)} ${tags.padEnd(20)} ${tool.description.split(".")[0]}.`;
}

async function list(): Promise<number> {
  const cdp = await connect({ port: port(), waitMs: 1_500 }).catch(() => null);
  if (!cdp) {
    console.error(
      `No CDP on 127.0.0.1:${port()} — run: bun run dev (BASALT_CDP_PORT overrides)`,
    );
    return 2;
  }
  try {
    const registry = await waitForRegistry(cdp);
    if (registry.state !== "present") {
      console.error(
        registry.state === "absent"
          ? "This build has no agent tool registry. Tools exist in dev and VITE_BENCH builds only."
          : `Registry unreadable: ${registry.reason}`,
      );
      return 2;
    }
    if (flag("json")) {
      console.log(JSON.stringify(registry.info.tools, null, 2));
      return 0;
    }
    const sorted = [...registry.info.tools].sort((a, b) => a.name.localeCompare(b.name));
    console.log(
      `${registry.info.tools.length} tools (${registry.info.version}, build ${registry.info.build})\n`,
    );
    console.log(sorted.map(formatRow).join("\n"));
    return 0;
  } finally {
    cdp.close();
  }
}

const VALUE_FLAGS = new Set(["port", "timeout"]);

/** Positional args with `--flag value` pairs removed, so `--timeout 5000` is not read as JSON. */
function positionals(): string[] {
  const args = process.argv.slice(2);
  const out: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index]!;
    if (!value.startsWith("--")) {
      out.push(value);
      continue;
    }
    if (VALUE_FLAGS.has(value.slice(2))) index += 1;
  }
  return out;
}

async function call(): Promise<number> {
  const positional = positionals();
  const name = positional[1];
  if (!name) {
    console.error(
      "usage: bun run agent:call <tool> [json-args]\nrun: bun run agent:list to see the catalog",
    );
    return 1;
  }
  const rawArgs = positional[2] ?? "{}";
  let args: unknown;
  try {
    args = JSON.parse(rawArgs);
  } catch {
    console.error(`agent:call: arguments are not valid JSON: ${rawArgs}`);
    return 1;
  }

  const cdp = await connect({ port: port(), waitMs: 1_500 }).catch(() => null);
  if (!cdp) {
    console.error(
      `No CDP on 127.0.0.1:${port()} — run: bun run dev (BASALT_CDP_PORT overrides)`,
    );
    return 2;
  }
  try {
    const registry = await waitForRegistry(cdp);
    if (registry.state !== "present") {
      console.error(
        registry.state === "absent"
          ? "This build has no agent tool registry. Tools exist in dev and VITE_BENCH builds only."
          : `Registry unreadable: ${registry.reason}`,
      );
      return 2;
    }
    const known = registry.info.tools.some((tool) => tool.name === name);
    if (!known) {
      const names = registry.info.tools.map((tool) => tool.name).sort().join(", ");
      console.error(`agent:call: unknown tool "${name}".\nAvailable: ${names}`);
      return 1;
    }

    const timeoutMs = Number(arg("timeout", "15000"));
    const expression = `window["${AGENT_REGISTRY_KEY}"].call(${JSON.stringify(name)}, ${JSON.stringify(args)})`;
    const started = Date.now();
    const result = await cdp.evaluate<unknown>(expression, { timeoutMs });
    const elapsed = Date.now() - started;
    const output = JSON.stringify(result, null, flag("raw") ? 1 : 2);
    console.log(output);
    if (!flag("quiet")) {
      process.stderr.write(`[agent:call] ${name} ${elapsed}ms ${output.length}B\n`);
    }
    const failed =
      typeof result === "object" && result !== null && "ok" in result && result.ok === false;
    return failed ? 1 : 0;
  } catch (error) {
    console.error(`agent:call: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  } finally {
    cdp.close();
  }
}

const command = process.argv[2];
const runners: Record<string, () => Promise<number>> = { doctor, list, call };
const runner = runners[command];
if (!runner) {
  console.error("usage: bun scripts/agent/ctl.ts <doctor|list|call> [args]");
  process.exit(1);
}
process.exit(await runner());
