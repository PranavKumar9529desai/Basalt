/**
 * One live CDP session against the running app's agent tool registry.
 *
 * Both doors connect through here — `agent:call` (one tool per invocation) and
 * `agent:run` (a script, many tools, one invocation). A tool evaluated two ways
 * is two contracts, and the second one drifts.
 */
import { connect, DEFAULT_PORT, type Cdp, type ConsoleEvent } from "./cdp";
export type { ConsoleEvent };
import { runCdpTool } from "./probes";
import { setTimeout as delay } from "node:timers/promises";
import {
  findWorktreeRoot,
  resolveActiveInstance,
  type DevInstanceMarker,
} from "./instance";
import {
  AGENT_REGISTRY_KEY,
  type AgentToolSpec,
} from "../../apps/desktop/src/renderer/shared/agent/catalog";

/** The envelope every `registry.call` returns. */
export interface AgentToolResult {
  ok: boolean;
  tool: string;
  ms: number;
  data?: unknown;
  error?: string;
}

/** What the live registry reports about itself. */
export interface RegistryInfo {
  version: string;
  build: string;
  mutate: boolean;
  tools: AgentToolSpec[];
}

export type RegistryState =
  | { state: "present"; info: RegistryInfo }
  | { state: "absent" }
  | { state: "error"; reason: string };

export interface Session {
  readonly cdp: Cdp;
  readonly info: RegistryInfo;
  /** Run one tool; throws with the renderer's message when the tool failed. */
  call<T = unknown>(name: string, args?: Record<string, unknown>): Promise<T>;
  /** Run one tool and keep the envelope, for callers that must inspect `ok`. */
  tryCall(name: string, args?: Record<string, unknown>): Promise<AgentToolResult>;
  close(): void;
}

export interface OpenSessionOptions {
  /** Devtools port; defaults to `BASALT_CDP_PORT`, then 9222. */
  port?: number;
  /** Explicit instance id; defaults to sole active instance marker. */
  instance?: string;
  /** Per-tool protocol timeout. */
  timeoutMs?: number;
  /** How long to wait for the app's CDP endpoint to appear. */
  waitMs?: number;
  /** How long to wait for the registry handle after connecting. */
  registryTimeoutMs?: number;
}

/**
 * A session failure that already knows which exit code it deserves: `env` means
 * the app or its registry is not usable (exit 2), not that a tool threw (exit 1).
 */
export class AgentSessionError extends Error {
  constructor(
    message: string,
    readonly env: boolean,
  ) {
    super(message);
    this.name = "AgentSessionError";
  }
}

/**
 * The install runs after the first React paint, and a cold Vite start compiles
 * modules before that paint — 8s was a false "no tools in this build" verdict
 * on a warm disk. Long enough to outlast a cold boot, short enough that a
 * genuinely release build still answers quickly.
 */
const REGISTRY_TIMEOUT_MS = 20_000;

export function resolveAgentPort(
  explicitPort?: number,
  explicitInstance?: string,
): number {
  if (explicitPort) return explicitPort;
  if (process.env.BASALT_CDP_PORT) {
    const envPort = Number(process.env.BASALT_CDP_PORT);
    if (Number.isFinite(envPort) && envPort > 0) return envPort;
  }
  const instanceId = explicitInstance || process.env.BASALT_INSTANCE_ID;
  const worktree = findWorktreeRoot();
  const resolution = resolveActiveInstance(worktree, instanceId);
  if (resolution.error) {
    throw new AgentSessionError(resolution.error, true);
  }
  if (resolution.marker) {
    return resolution.marker.cdpPort;
  }
  return DEFAULT_PORT;
}

export function getActiveDevInstance(
  explicitInstance?: string,
): DevInstanceMarker | null {
  const instanceId = explicitInstance || process.env.BASALT_INSTANCE_ID;
  const worktree = findWorktreeRoot();
  const resolution = resolveActiveInstance(worktree, instanceId);
  return resolution.marker;
}

/**
 * Read the registry handle, tolerating three distinct failure states. Kept
 * separate from `waitForRegistry` so `agent:doctor` can report which one it hit.
 */
export async function readRegistry(cdp: Cdp): Promise<RegistryState> {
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
function sleep(ms: number): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
}

export async function waitForRegistry(cdp: Cdp, timeoutMs = REGISTRY_TIMEOUT_MS): Promise<RegistryState> {
  const deadline = Date.now() + timeoutMs;
  let last = await readRegistry(cdp);
  while (last.state === "absent" && Date.now() < deadline) {
    await sleep(400);
    last = await readRegistry(cdp);
  }
  return last;
}

/** One wording for both doors: a missing registry is a build fact, not a bug. */
export function registryUnavailableMessage(state: RegistryState): string {
  if (state.state === "absent") {
    return "This build has no agent tool registry. Tools exist in dev and VITE_BENCH builds only.";
  }
  if (state.state === "error") return `Registry unreadable: ${state.reason}`;
  return "Registry present";
}

export async function openSession(options: OpenSessionOptions = {}): Promise<Session> {
  const port = resolveAgentPort(options.port, options.instance);
  const timeoutMs = options.timeoutMs ?? 15_000;

  let cdp: Cdp;
  try {
    cdp = await connect({ port, waitMs: options.waitMs ?? 1_500 });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    // `reason` already names the port and the fix; do not repeat them here.
    throw new AgentSessionError(`No CDP on 127.0.0.1:${port}: ${reason}`, true);
  }

  const registry = await waitForRegistry(cdp, options.registryTimeoutMs ?? REGISTRY_TIMEOUT_MS);
  if (registry.state !== "present") {
    cdp.close();
    throw new AgentSessionError(registryUnavailableMessage(registry), true);
  }
  lastCdp = cdp;

  const tryCall = async (
    name: string,
    args: Record<string, unknown> = {},
  ): Promise<AgentToolResult> => {
    const started = performance.now();
    // A cdp-runtime tool needs the protocol (Performance, Tracing), so it runs
    // here instead of inside the page. Its page half still goes through the
    // renderer's probe handle, one window, one call.
    const spec = registry.info.tools.find((tool) => tool.name === name);
    if (spec?.runtime === "cdp") {
      if (spec.mutating && !registry.info.mutate) {
        return {
          ok: false,
          tool: name,
          ms: 0,
          error: `"${name}" mutates app state; start the app with VITE_AGENT_MUTATE=1 to enable it`,
        };
      }
      const callRenderer = async <T = unknown>(
        toolName: string,
        toolArgs: Record<string, unknown> = {},
      ): Promise<T> => {
        const expr = `window[${JSON.stringify(AGENT_REGISTRY_KEY)}].call(${JSON.stringify(
          toolName,
        )}, ${JSON.stringify(toolArgs)})`;
        const res = await cdp.evaluate<AgentToolResult>(expr, { timeoutMs });
        if (typeof res !== "object" || res === null || typeof res.ok !== "boolean") {
          throw new AgentSessionError(
            `registry returned a non-envelope for "${toolName}": ${JSON.stringify(res)}`,
            false,
          );
        }
        if (!res.ok) throw new Error(`${res.tool}: ${res.error ?? "unknown failure"}`);
        return res.data as T;
      };
      try {
        const data = await runCdpTool(name, cdp, args, {
          build: registry.info.build,
          callRenderer,
        });
        return { ok: true, tool: name, ms: Math.round(performance.now() - started), data };
      } catch (error) {
        return {
          ok: false,
          tool: name,
          ms: Math.round(performance.now() - started),
          error: error instanceof Error ? error.message : String(error),
        };
      }
    }
    // The name and args are the only caller-controlled parts; both are JSON so
    // neither can terminate the expression.
    const expression = `window[${JSON.stringify(AGENT_REGISTRY_KEY)}].call(${JSON.stringify(
      name,
    )}, ${JSON.stringify(args)})`;
    const result = await cdp.evaluate<AgentToolResult>(expression, { timeoutMs });
    if (typeof result !== "object" || result === null || typeof result.ok !== "boolean") {
      throw new AgentSessionError(
        `registry returned a non-envelope for "${name}": ${JSON.stringify(result)}`,
        false,
      );
    }
    return result;
  };

  return {
    cdp,
    info: registry.info,
    tryCall,
    async call<T = unknown>(name: string, args?: Record<string, unknown>): Promise<T> {
      const result = await tryCall(name, args);
      // A failed tool must never look like an empty result.
      if (!result.ok) throw new Error(`${result.tool}: ${result.error ?? "unknown failure"}`);
      return result.data as T;
    },
    close: () => {
      if (lastCdp === cdp) lastCdp = null;
      cdp.close();
    },
  };
}

let lastCdp: Cdp | null = null;

/**
 * Recent renderer exceptions / console.error / Log entries. Accepts an
 * explicit connection or defaults to the most recent session connection.
 */
export function consoleTail(limit?: number): ConsoleEvent[];
export function consoleTail(cdp: Cdp, limit?: number): ConsoleEvent[];
export function consoleTail(
  source?: Cdp | number,
  limit?: number,
): ConsoleEvent[] {
  if (typeof source === "object" && source !== null) {
    return source.consoleTail(limit);
  }
  const count = typeof source === "number" ? source : limit;
  return lastCdp ? lastCdp.consoleTail(count) : [];
}

/** Clear the recent console/exception ring buffer. */
export function clearConsole(cdp?: Cdp): void {
  (cdp ?? lastCdp)?.clearConsole();
}

/**
 * The session a script runs against. `agent:run` opens it before importing the
 * script and closes it afterwards, so `session()` never opens a second
 * connection — one script, one socket, whatever it calls.
 */
let shared: Promise<Session> | null = null;

export function session(options?: OpenSessionOptions): Promise<Session> {
  shared ??= openSession(options);
  return shared;
}

/** Retry one registry call while a vault switch rehydrates the workspace. */
export async function retryingCall<T>(
  api: Session,
  name: string,
  args: Record<string, unknown> = {},
  timeoutMs = 30_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      return await api.call<T>(name, args);
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await delay(250);
    }
  }
}

export function closeSession(): void {
  if (shared === null) return;
  // A session that failed to open has nothing to close; swallow that here so a
  // failed run reports the original error, not a teardown error.
  void shared.then((open) => open.close()).catch(() => undefined);
  shared = null;
}
