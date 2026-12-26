import { themes, type ThemeId } from "@workspace/theme/manifest";
import {
  createSignalStore,
  type SignalStore,
} from "@workspace/utils/pure";
import type { ThemeTransitionShape } from "./settingsCore";
import type { RevealOrigin } from "@workspace/ui/lib/theme-transition";

export interface LiveThemePreviewState {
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

export type LiveThemePreviewStore = SignalStore<LiveThemePreviewState>;

export interface LiveThemePreviewEffects {
  applyTheme(themeId: ThemeId): void;
  runTransition(
    themeId: ThemeId,
    shape: ThemeTransitionShape,
    origin: RevealOrigin | undefined,
    onComplete: () => void,
  ): void;
  refreshEditorCaches(): void;
}

export interface LiveThemePreviewDeps {
  effects: LiveThemePreviewEffects;
  getTransitionShape(): ThemeTransitionShape | undefined;
  setTheme(themeId: ThemeId): void;
}

function isValidThemeId(id: string): id is ThemeId {
  return themes.some((t) => t.id === id);
}

/**
 * Live theme preview controller. Host presentation owns one instance and
 * injects DOM/transition effects; browsing stays local to the picker until
 * `commit()` persists the selected theme.
 */
export function createLiveThemePreviewStore(
  deps: LiveThemePreviewDeps,
): LiveThemePreviewStore {
  return createSignalStore<LiveThemePreviewState>((set, get) => ({
    isOpen: false,
    initialThemeId: null,
    candidateThemeId: null,

    open: (currentThemeId: ThemeId) => {
      set({
        isOpen: true,
        initialThemeId: currentThemeId,
        candidateThemeId: currentThemeId,
      });
      deps.effects.applyTheme(currentThemeId);
    },

    close: () => {
      set({ isOpen: false, initialThemeId: null, candidateThemeId: null });
    },

    setCandidate: (id: ThemeId) => {
      if (!isValidThemeId(id)) return;
      const { isOpen } = get();
      if (!isOpen) return;
      set({ candidateThemeId: id });
    },

    commit: (origin?: RevealOrigin) => {
      const { candidateThemeId, initialThemeId } = get();
      if (!candidateThemeId || !initialThemeId) return;

      const shape = deps.getTransitionShape() || "circle";
      deps.effects.runTransition(candidateThemeId, shape, origin, () => {
        deps.setTheme(candidateThemeId);
        deps.effects.applyTheme(candidateThemeId);
        deps.effects.refreshEditorCaches();
      });
      set({ isOpen: false, initialThemeId: null, candidateThemeId: null });
    },

    revert: () => {
      const { initialThemeId } = get();
      if (!initialThemeId) return;
      deps.effects.applyTheme(initialThemeId);
      deps.effects.refreshEditorCaches();
      set({ isOpen: false, initialThemeId: null, candidateThemeId: null });
    },
  }));
}
