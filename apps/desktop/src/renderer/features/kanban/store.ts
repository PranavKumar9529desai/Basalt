/**
 * Board-local UI preferences (ADR-042 §2.8) — display-only, session-scoped,
 * plain zustand like the templates picker store. Explicitly NOT the
 * `%% kanban:settings` codeblock, which v1 treats as read-only verbatim.
 */

import { create } from "zustand";

export type NewCardPosition = "append" | "prepend";
export type LaneWidth = 240 | 280 | 320;

export interface BoardPrefs {
  /** Where a new card lands inside a lane. */
  newCardPosition: NewCardPosition;
  /** Column width in px (plugin default 280). */
  laneWidth: LaneWidth;
  /** Hide the `@date` chip on cards. */
  hideDates: boolean;
  /** Hide the `#tag` chips on cards. */
  hideTags: boolean;
  setNewCardPosition: (position: NewCardPosition) => void;
  setLaneWidth: (width: LaneWidth) => void;
  setHideDates: (hide: boolean) => void;
  setHideTags: (hide: boolean) => void;
}

export const useBoardPrefsStore = create<BoardPrefs>()((set) => ({
  newCardPosition: "append",
  laneWidth: 280,
  hideDates: false,
  hideTags: false,
  setNewCardPosition: (newCardPosition) => set({ newCardPosition }),
  setLaneWidth: (laneWidth) => set({ laneWidth }),
  setHideDates: (hideDates) => set({ hideDates }),
  setHideTags: (hideTags) => set({ hideTags }),
}));
