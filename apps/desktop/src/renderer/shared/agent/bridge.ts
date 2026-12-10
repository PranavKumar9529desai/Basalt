/**
 * UI SDK agent bridge: snapshots, queries and acts on mounted controls by
 * accessible name (ADR-0092 — the registry's descriptor tools delegate here
 * rather than to the DOM). Created once inside the dev/bench-gated
 * `install()` in `registry.ts`; this module is reachable only through that
 * dynamic import.
 */
// oxlint-disable-next-line basalt/no-base-ui-imports-in-apps -- createAgent is the SDK's bridge entry, not a primitive: it must share the vendor core copy the components use, and no @workspace/ui wrapper for it exists.
import { createAgent, type AgentComponent } from "@ui-sdk/react/agent";
import { clampList } from "./output";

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

export async function uiAct(args: { steps: UiStep[]; confirm?: boolean }) {
  state.confirmed = args.confirm === true;
  try {
    const result = await requireBridge().act({ steps: args.steps });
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
    return result;
  } finally {
    state.confirmed = false;
  }
}
