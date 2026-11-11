import { create } from "zustand";
import { devtools } from "zustand/middleware";
import { themes, type ThemeId } from "@workspace/theme/manifest";
import {
  getSetting,
  setSetting,
  type ThemeTransitionShape,
} from "./settings-data";
import {
  applyThemeToDOM,
  runThemeTransition,
  type RevealOrigin,
} from "./theme-transition";
function refreshEditorThemeCaches() {
  void import("@workspace/editor").then((m) => {
    m.clearMermaidCache();
    m.clearMathCache();
    // No imperative widget refresh: the theme is part of the diagram identity,
    // so every pane rebuilds on this event and remounts its diagrams.
    document.dispatchEvent(new Event(m.MERMAID_APPEARANCE_EVENT));
  });
}

/** Zustand store for live theme preview state. */
interface LiveThemePreviewStore {
  /** Whether the theme picker modal is open. */
  isOpen: boolean;
  /** The theme that was active when the picker was opened. */
  initialThemeId: ThemeId | null;
  /** The currently highlighted/previewed theme candidate. */
  candidateThemeId: ThemeId | null;

  /** Open the preview with the current theme as initial. */
  open: (currentThemeId: ThemeId) => void;
  /** Close the preview, discarding any uncommitted candidate. */
  close: () => void;
  /** Set the candidate theme for live preview (does NOT persist). */
  setCandidate: (id: ThemeId) => void;
  /** Commit the candidate theme, reveal it, persist on completion, and close. */
  commit: (origin?: RevealOrigin) => void;
  /** Revert to the initial theme and close. */
  revert: () => void;
}

/**
 * Validate that a theme ID exists in the manifest.
 */
function isValidThemeId(id: string): id is ThemeId {
  return themes.some((t) => t.id === id);
}

/**
 * Live theme preview controller.
 *
 * Manages transient theme previews for the theme picker without dirtying
 * persisted settings until the user explicitly commits.
 *
 * - Browsing candidates updates `document.documentElement` attributes live
 *   via `useLayoutEffect` for zero-flash morphing.
 * - `commit(origin)` delegates the reveal animation and persists on completion.
 * - `revert()` (or Escape/backdrop/unmount) restores the initial theme.
 */
export const useLiveThemePreviewStore = create<LiveThemePreviewStore>()(
  devtools(
    (set, get) => ({
      isOpen: false,
      initialThemeId: null,
      candidateThemeId: null,

      open: (currentThemeId: ThemeId) => {
        set({
          isOpen: true,
          initialThemeId: currentThemeId,
          candidateThemeId: currentThemeId,
        });
        // Apply immediately so the first frame matches
        applyThemeToDOM(currentThemeId);
      },

      close: () => {
        set({ isOpen: false, initialThemeId: null, candidateThemeId: null });
      },

      setCandidate: (id: ThemeId) => {
        if (!isValidThemeId(id)) return;
        const { isOpen } = get();
        if (!isOpen) return;
        // Browsing stays static on the background for zero-lag 120fps carousel
        set({ candidateThemeId: id });
      },

      commit: (origin?: RevealOrigin) => {
        const { candidateThemeId, initialThemeId } = get();
        if (!candidateThemeId || !initialThemeId) return;

        const shape =
          (getSetting("themeTransitionShape") as ThemeTransitionShape) ||
          "circle";
        runThemeTransition(candidateThemeId, shape, origin, () => {
          setSetting("theme", candidateThemeId);
          applyThemeToDOM(candidateThemeId);
          refreshEditorThemeCaches();
        });
        // Close store state
        set({ isOpen: false, initialThemeId: null, candidateThemeId: null });
      },

      revert: () => {
        const { initialThemeId } = get();
        if (!initialThemeId) return;
        // Restore the original theme on DOM
        applyThemeToDOM(initialThemeId);
        refreshEditorThemeCaches();
        set({ isOpen: false, initialThemeId: null, candidateThemeId: null });
      },
    }),
    { name: "live-theme-preview" },
  ),
);

/** Alias hook for useLiveThemePreviewStore. */
export const useLiveThemePreview = useLiveThemePreviewStore;
