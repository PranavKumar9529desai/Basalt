#!/usr/bin/env bun
/**
 * `agent:run <script.ts> [--port N]` — run an agent script against the live app.
 *
 * One process, one CDP connection, as many tool calls as the script needs; only
 * what the script prints reaches the caller's context. That is the whole point:
 * a scenario that probes eight states costs one round trip, not eight, and the
 * intermediate payloads never accumulate.
 *
 * The script imports `session()` from `./session` and gets the connection this
 * runner already opened — one script, one socket, by construction. It may use
 * `check()`/`report()` from `./checks` to return a verdict instead of a dump.
 *
 * Exit codes match the rest of the layer: 0 all checks passed, 1 a check or the
 * script failed, 2 the app or its registry is not usable.
 */
import path from "node:path";
import { importWithAgentAlias } from "./alias";
import { arg, flag, positionals } from "./args";
import { AgentSessionError, closeSession, resolveAgentPort, session } from "./session";

const positional = positionals();
const target = positional[0];

if (!target) {
  console.error(
    "usage: bun run agent:run <script.ts> [--port N]\n" +
      "the script imports { session } from '../session' and calls session().then(s => s.call(...))",
  );
  process.exit(1);
}

const started = Date.now();
try {
  // Connect before importing the script: a dead app must fail as an environment
  // problem, not as a stack trace from inside the script's first call.
  await session({
    port: resolveAgentPort(Number(arg("port")) || undefined, arg("instance")),
  });
  // The script path is chosen at run time, so it cannot be a static import;
  // this runner exists precisely to load a caller-supplied file. `@agent/*`
  // resolves to this worktree's scripts/agent modules for portable scratch scripts.
  await importWithAgentAlias(path.resolve(target));
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`agent:run: ${message}`);
  if (error instanceof Error && error.stack && flag("trace")) console.error(error.stack);
  process.exitCode = error instanceof AgentSessionError && error.env ? 2 : 1;
} finally {
  closeSession();
  if (!flag("quiet")) {
    process.stderr.write(`[agent:run] ${target} ${Date.now() - started}ms\n`);
  }
}
