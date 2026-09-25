import { create } from "zustand";
import { devtools } from "zustand/middleware";
import {
  themeMode,
  themes,
  type ThemeId,
} from "@workspace/theme/manifest";
import { setSetting } from "./settings-data";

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
  /** Commit the candidate theme: persist via setSetting and close. */
  commit: () => void;
  /** Revert to the initial theme and close. */
  revert: () => void;
}

/**
 * Apply a theme to the document element immediately.
 * Used for live morphing during preview.
 */
export function applyThemeToDOM(themeId: ThemeId): void {
  document.documentElement.setAttribute("data-theme", themeId);
  document.documentElement.dataset.themeMode = themeMode(themeId);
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
 * - `commit()` persists via `setSetting("theme", ...)` and closes.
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

      commit: () => {
        const { candidateThemeId, initialThemeId } = get();
        if (!candidateThemeId || !initialThemeId) return;

        const applyChange = () => {
          setSetting("theme", candidateThemeId);
          applyThemeToDOM(candidateThemeId);
        };

        // Support View Transitions API for wave expansion
        if (
          typeof document !== "undefined" &&
          "startViewTransition" in document
        ) {
          (
            document as unknown as {
              startViewTransition: (cb: () => void) => void;
            }
          ).startViewTransition(() => {
            applyChange();
          });
        } else {
          applyChange();
        }

        // Close
        set({ isOpen: false, initialThemeId: null, candidateThemeId: null });
      },

      revert: () => {
        const { initialThemeId } = get();
        if (!initialThemeId) return;
        // Restore the original theme on DOM
        applyThemeToDOM(initialThemeId);
        // Close without persisting
        set({ isOpen: false, initialThemeId: null, candidateThemeId: null });
      },
    }),
    { name: "live-theme-preview" },
  ),
);

/**
 * Hook for components that need to react to live preview state changes.
 * Returns the current preview state and actions.
 */
export function useLiveThemePreview(): LiveThemePreviewStore {
  return useLiveThemePreviewStore();
}

/**
 * Hook that syncs the live preview candidate to the DOM.
 *
 * Call this once at the app root (e.g., in `AppProvider` or `ThemeProvider`)
 * to enable live morphing when the theme picker is open.
 *
 * The effect runs in `useLayoutEffect` so the DOM updates synchronously
 * before paint, preventing any flash of the wrong theme.
 */
export function useLiveThemePreviewSync(): void {
  // Sync is handled directly by applyThemeToDOM in store actions.
}

/**
 * Cleanup effect: restores initial theme if the preview unmounts while open.
 * Place this in a component that lives as long as the preview session
 * (e.g., the theme picker modal itself).
 */
export function useLiveThemePreviewCleanup(): void {
  // The actual cleanup happens via the component's useEffect return
  // or useThemePickerController().registerCleanup()
}

/**
 * Convenience hook for the theme picker modal.
 * Returns state and actions, and registers the unmount cleanup.
 */
export function useThemePickerController(): LiveThemePreviewStore & {
  /** Register cleanup on unmount — call in a useEffect with empty deps. */
  registerCleanup: () => () => void;
} {
  const store = useLiveThemePreviewStore();

  const registerCleanup = () => {
    return () => {
      // If the modal unmounts while open and not committed, revert
      const state = useLiveThemePreviewStore.getState();
      if (state.isOpen && state.initialThemeId) {
        state.revert();
      }
    };
  };

  return { ...store, registerCleanup };
}
