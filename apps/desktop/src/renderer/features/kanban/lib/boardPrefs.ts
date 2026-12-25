/**
 * Board-local display preferences (ADR-042 §2.8), created per board mount.
 * The `%% kanban:settings` codeblock stays read-only verbatim.
 */
import { signal, type Signal } from "@workspace/utils/pure";

export type NewCardPosition = "append" | "prepend";
export type LaneWidth = 240 | 280 | 320;

export interface BoardPrefs {
  readonly newCardPosition: Signal<NewCardPosition>;
  readonly laneWidth: Signal<LaneWidth>;
  readonly hideDates: Signal<boolean>;
  readonly hideTags: Signal<boolean>;
  setNewCardPosition(position: NewCardPosition): void;
  setLaneWidth(width: LaneWidth): void;
  setHideDates(hide: boolean): void;
  setHideTags(hide: boolean): void;
}

export interface BoardPrefsInitial {
  readonly newCardPosition?: NewCardPosition;
  readonly laneWidth?: LaneWidth;
  readonly hideDates?: boolean;
  readonly hideTags?: boolean;
}

export function createBoardPrefs(initial: BoardPrefsInitial = {}): BoardPrefs {
  const newCardPosition = signal<NewCardPosition>(
    initial.newCardPosition ?? "append",
  );
  const laneWidth = signal<LaneWidth>(initial.laneWidth ?? 280);
  const hideDates = signal<boolean>(initial.hideDates ?? false);
  const hideTags = signal<boolean>(initial.hideTags ?? false);
  return {
    newCardPosition,
    laneWidth,
    hideDates,
    hideTags,
    setNewCardPosition: (position) => newCardPosition.set(position),
    setLaneWidth: (width) => laneWidth.set(width),
    setHideDates: (hide) => hideDates.set(hide),
    setHideTags: (hide) => hideTags.set(hide),
  };
}
