import { EditorView } from "@codemirror/view";
import { glyphSvg } from "@workspace/ui/components/icons";
import type { EditorCapabilities } from "../capabilities";

/** The `</>` glyph every source-reveal affordance uses (code chips, media
 *  chrome). One string so the icon cannot drift between widgets. */
export const CODE_TOGGLE_ICON = glyphSvg("code-2", 14);

export interface CodeToggleButtonOptions {
  className?: string;
  title?: string;
  /**
   * Preserve the click-time scroll anchor across the collapse (default true).
   *
   * Collapsing a tall block widget to raw markdown shrinks the content by the
   * widget's height in one synchronous transaction. The browser then clamps
   * `scrollTop` (near-bottom collapse) or CodeMirror re-anchors on the next
   * measure against shifted geometry, which readers perceive as a "jump" when
   * they click the `</>` icon. Capturing `view.scrollSnapshot()` before the
   * dispatch and replaying it with/after the collapse keeps the clicked
   * block's top line at its original screen Y wherever the scroll range still
   * reaches (the only hard floor is content that literally no longer exists
   * below the fold).
   */
  preserveAnchor?: boolean;
}

/**
 * Creates a standardized Code Toggle Button DOM element with high z-index and
 * backdrop blur overlay, used across Tables, Asset Embeds, and DQL widgets.
 */
export function createCodeToggleButton(
  capabilities: EditorCapabilities,
  onToggle: (capabilities: EditorCapabilities) => void,
  options?: CodeToggleButtonOptions,
): HTMLButtonElement {
  const btn = document.createElement("button");
  const extraClass = options?.className ? ` ${options.className}` : "";
  btn.className = `cm-code-btn-toggle cm-widget-source${extraClass}`;
  btn.type = "button";
  const title = options?.title ?? "Edit as raw Markdown";
  btn.title = title;
  btn.setAttribute("aria-label", title);
  btn.innerHTML = CODE_TOGGLE_ICON;

  btn.addEventListener("mousedown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (options?.preserveAnchor !== false) {
      // Snapshot BEFORE the collapse: the widget block is still the fold
      // anchor here, so the anchor line survives the collapse as the raw
      // block's first line and CM re-glues the fold to it.
      const snapshot = capabilities.scrollSnapshot();
      onToggle(capabilities);
      // Replay after the collapse so CodeMirror restores the fold to its
      // pre-click anchor; the browser's near-bottom clamp already ran during
      // the collapse dispatch, so this either pins the exact position or the
      // true content floor (nothing below) limits it.
      capabilities.dispatch({ effects: snapshot });
    } else {
      onToggle(capabilities);
    }
    capabilities.focus();
  });

  return btn;
}

export const CODE_TOGGLE_BUTTON_THEME = EditorView.baseTheme({
  ".cm-code-btn-toggle": {
    position: "absolute",
    top: "6px",
    right: "6px",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: "26px",
    height: "26px",
    borderRadius: "var(--sat-radius-sm, 4px)",
    // Tokens only: this chip floats over a code block or a table in every theme,
    // and a hardcoded slate fill made it a dark square on light themes.
    background: "var(--sat-surface-2)",
    border: "1px solid var(--sat-layout-border)",
    color: "var(--sat-text-muted)",
    boxShadow: "var(--sat-shadow-md)",
    cursor: "pointer",
    opacity: "0.75",
    transition:
      "opacity 0.15s ease, background 0.15s ease, color 0.15s ease, transform 0.1s ease",
    zIndex: "50",
  },
  // One chip per edit unit: a widget's source control belongs to the widget
  // under the pointer, so it stays invisible until its own row is hovered (or
  // the chip itself is reachable by keyboard). The callout chip carries no
  // `cm-widget-source` and is unaffected.
  ".cm-code-btn-toggle.cm-widget-source": {
    opacity: "0",
    pointerEvents: "none",
  },
  "*:hover > .cm-code-btn-toggle.cm-widget-source": {
    opacity: "0.85",
    pointerEvents: "auto",
  },
  ".cm-code-btn-toggle.cm-widget-source:focus-visible": {
    opacity: "0.85",
    pointerEvents: "auto",
  },
  ".cm-code-btn-toggle:hover": {
    background: "var(--sat-surface-3)",
    color: "var(--sat-accent-fill)",
    transform: "scale(1.05)",
    outline: "2px solid var(--sat-accent-fill)",
    outlineOffset: "1px",
  },
  ".cm-code-btn-toggle.cm-widget-source:hover": {
    opacity: "1",
  },
});
