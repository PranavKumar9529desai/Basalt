import { createSeqGuard, isSuperseded } from "@workspace/utils";

/** State patch accepted by an injected search state port. */
export type StateUpdate<State> =
  | Partial<State>
  | ((state: State) => Partial<State>);

export type StateSetter<State> = (update: StateUpdate<State>) => void;

/**
 * A self-contained async result channel with its own seq guard.
 * Encapsulates: trim/guard → min-length → loading → stale-drop → error/result.
 * Selection navigation (next/prev) is included when a selection config is provided.
 */
export interface ResultChannel {
  /** Run the fetch pipeline for `query`; drops stale responses. */
  run: (query: string) => Promise<void>;
  /** Bump the sequence so in-flight responses are dropped. */
  invalidate: () => void;
  /** Move selection forward (null if channel has no selection). */
  selectNext: (() => void) | null;
  /** Move selection backward (null if channel has no selection). */
  selectPrev: (() => void) | null;
}

interface SelectionConfig<State> {
  /** State field holding the selected index. */
  field: "searchSelectedIndex";
  /** Current selectable item count. */
  count: (s: State) => number;
}

export interface ChannelConfig<State, R> {
  /** Fetch function with limit already applied. */
  fetch: (q: string) => Promise<R>;
  /** Selection behavior; omit for channels without selection (dock). */
  selection?: SelectionConfig<State>;
  /** Minimum query length to trigger fetch (defaults to 2). */
  minQueryLength?: number;
  /** Partial applied when the query is too short. */
  onSkip: (q: string) => Partial<State>;
  /** Partial applied before the await. */
  onStart: () => Partial<State>;
  /** Partial applied for a fresh response. */
  onSuccess: (payload: R, q: string) => Partial<State>;
  /** Fresh failure; superseded settles loading only, with no error. */
  onError: (superseded: boolean) => Partial<State>;
  /** Log prefix so a failure still names its channel. */
  label: string;
  guarded?: boolean; // false: Rust ticket supersedes stale runs
}

/** Create a result channel with its own seq guard and shared pipeline. */
export function createResultChannel<
  State extends { searchSelectedIndex: number },
  R,
>(
  set: StateSetter<State>,
  get: () => State,
  config: ChannelConfig<State, R>,
): ResultChannel {
  const guard = config.guarded === false ? null : createSeqGuard();
  // Reset fence for unguarded channels: invalidate (reset/reopen) bumps
  // the epoch so a response landing after the reset is dropped, while
  // overlapping runs still settle through Rust ticket supersession.
  let resetEpoch = 0;
  let latestRun = 0;

  const run = async (query: string): Promise<void> => {
    const runId = ++latestRun;
    const seq = guard?.next();
    const epochAtStart = resetEpoch;
    const q = query.trim();
    const minLen = config.minQueryLength ?? 2;
    if (q.length < minLen) {
      // Selection resets to 0 on skip if the channel has one.
      const selReset = config.selection ? { [config.selection.field]: 0 } : {};
      set({ ...config.onSkip(q), ...selReset });
      return;
    }
    set(config.onStart());
    try {
      const payload = await config.fetch(q);
      if (epochAtStart !== resetEpoch) return;
      if (runId !== latestRun) return;
      if (guard && seq !== undefined && !guard.isCurrent(seq)) return;
      const selReset = config.selection ? { [config.selection.field]: 0 } : {};
      set({ ...config.onSuccess(payload, q), ...selReset });
    } catch (err) {
      if (epochAtStart !== resetEpoch) return;
      if (
        runId !== latestRun ||
        (guard && seq !== undefined && !guard.isCurrent(seq))
      ) {
        return;
      }
      // Current + superseded: settle loading here, no error flash.
      if (isSuperseded(err)) {
        set(config.onError(true));
        return;
      }
      console.error(`${config.label}:`, err);
      set(config.onError(false));
    }
  };

  const stepSelection = (delta: number): void => {
    const selection = config.selection;
    if (!selection) return;
    const s = get();
    const total = selection.count(s);
    if (total === 0) return;
    const cur = s[selection.field];
    set({ [selection.field]: (cur + delta + total) % total } as Partial<State>);
  };
  const selectNext = config.selection ? (): void => stepSelection(1) : null;
  const selectPrev = config.selection ? (): void => stepSelection(-1) : null;

  return {
    run,
    invalidate: () => {
      resetEpoch += 1;
      guard?.next();
    },
    selectNext,
    selectPrev,
  };
}
