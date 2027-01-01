/**
 * UI SDK agent bridge: snapshots, queries and acts on mounted controls by
 * accessible name (ADR-0092 — the registry's descriptor tools delegate here
 * rather than to the DOM). Created once inside the dev/bench-gated
 * `install()` in `registry.ts`; this module is reachable only through that
 * dynamic import.
 */
import { createAgent, type AgentComponent } from "@workspace/ui/components/ui/agent";
import { clampList, clampText, MAX_ROWS, MAX_TEXT_CHARS } from "./output";
import { assertWindowVisible, awaitWithFrameWatchdog } from "./tools/visibility";

export interface BridgeAllowOptions {
  /** Boot opt-out, mirrors `VITE_AGENT_MUTATE`: false refuses every step. */
  mutate: boolean;
  /** The current `ui_act` call passed `confirm: true`. */
  confirmed: boolean;
}

/** One step for `ui_act`, as the SDK's `act` takes it. */
export interface UiStep {
  ref: string;
  action: string;
  args?: unknown[];
}

export interface UiQueryArgs {
  text?: string;
  within?: string;
  kind?: string;
  closed?: boolean;
  from?: number;
  limit?: number;
}

/**
 * The permission policy as a pure decision, so tests can pin it without a
 * page: the boot opt-out refuses everything, and a step the page marked with
 * `data-agent-confirm` runs only when the caller explicitly confirmed.
 */
export function bridgeAllowDecision(
  options: BridgeAllowOptions,
  step: { confirm?: string },
): boolean {
  if (!options.mutate) return false;
  if (step.confirm && !options.confirmed) return false;
  return true;
}

/** Bind the decision to live bridge state (read per step, not per bridge). */
export function createBridgeAllow(getOptions: () => BridgeAllowOptions) {
  return (step: { confirm?: string }): boolean =>
    bridgeAllowDecision(getOptions(), step);
}

type UiAgent = ReturnType<typeof createAgent>;

let agent: UiAgent | null = null;
const state: BridgeAllowOptions = { mutate: false, confirmed: false };

/** Create the one bridge. Called from the gated registry `install()` only. */
export function ensureUiBridge(mutate: boolean): UiAgent {
  state.mutate = mutate;
  agent ??= createAgent({ allow: createBridgeAllow(() => state) });
  return agent;
}

function requireBridge(): UiAgent {
  if (!agent) {
    throw new Error(
      "ui bridge is not installed; the agent registry gate did not run",
    );
  }
  return agent;
}

export function uiSnapshot(
  limit?: number,
): ReturnType<typeof clampList<AgentComponent>> {
  return clampList(requireBridge().snapshot(), limit);
}

export async function uiQuery(args: UiQueryArgs) {
  const found = await requireBridge().query({
    text: args.text,
    within: args.within,
    kind: args.kind,
    closed: args.closed,
    from: args.from,
  });
  // The SDK answers `{ error }` for an unknown or ambiguous `within`; surface
  // it as a tool failure instead of an empty-looking success.
  if (!Array.isArray(found)) throw new Error(found.error);
  return clampList(found, args.limit);
}

/** Step budget for one `ui_act` call, mirroring the list-row cap. */
export const MAX_UI_ACT_STEPS = MAX_ROWS;

/**
 * Runs tasks one at a time in FIFO order. `ui_act` confirm state lives in
 * shared bridge state, so overlapping calls run sequentially instead of
 * interleaving their confirms.
 */
let actQueue: Promise<unknown> = Promise.resolve();

export function serializeUiAct<T>(task: () => Promise<T>): Promise<T> {
  const run = actQueue.then(task, task);
  actQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/** The SDK `act` result shape, as the registry hands it back. */
export interface UiActResult {
  ok: boolean;
  appeared?: AgentComponent[];
  values?: Record<string, unknown>;
  open?: AgentComponent[];
  steps?: Array<Record<string, unknown>>;
  error?: { step: number; message: string };
  [key: string]: unknown;
}

function clampValue(value: unknown): unknown {
  if (typeof value === "string" && value.length > MAX_TEXT_CHARS) {
    return clampText(value, MAX_TEXT_CHARS).text;
  }
  return value;
}

/**
 * Bounds an `act` result the way list and text tools bound theirs: row
 * lists at `MAX_ROWS`, long string values at `MAX_TEXT_CHARS`.
 */
export function clampUiActResult(result: UiActResult): UiActResult {
  const clamped: UiActResult = { ...result };
  if (Array.isArray(result.steps)) {
    clamped.steps = clampList(result.steps).items;
  }
  if (Array.isArray(result.appeared)) {
    clamped.appeared = clampList(result.appeared).items;
  }
  if (Array.isArray(result.open)) {
    clamped.open = clampList(result.open).items;
  }
  if (result.values) {
    const values: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(result.values)) {
      values[key] = clampValue(value);
    }
    clamped.values = values;
  }
  return clamped;
}

export async function uiAct(args: { steps: UiStep[]; confirm?: boolean }) {
  if (args.steps.length > MAX_UI_ACT_STEPS) {
    throw new Error(
      `ui_act accepts at most ${MAX_UI_ACT_STEPS} steps (got ${args.steps.length})`,
    );
  }
  const confirmed = args.confirm === true;
  assertWindowVisible("ui_act");
  return serializeUiAct(async () => {
    assertWindowVisible("ui_act");
    state.confirmed = confirmed;
    try {
      const result = await awaitWithFrameWatchdog(
        requireBridge().act({ steps: args.steps }),
        "ui_act",
      );
      // The registry turns a throw into `{ ok: false, error }`; re-raising the
      // SDK's message here keeps a failed step visibly failed, with its index.
      if (!result.ok) {
        const error = result.error;
        throw new Error(
          error
            ? `ui_act step ${error.step} failed: ${error.message}`
            : "ui_act failed",
        );
      }
      return clampUiActResult(result);
    } finally {
      state.confirmed = false;
    }
  });
}
