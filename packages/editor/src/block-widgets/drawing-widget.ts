import { isDrawingPath } from "@workspace/ui";
import { EditorView } from "@codemirror/view";
import type { BlockWidgetSpec } from "./registry";
import { createBoundedCache } from "./cache";

/** Module-level SVG cache. Key = `version:theme:path`. */
const drawingSvgCache = createBoundedCache<string>(128);

/** Drop cached drawing SVGs. Call when a drawing file changes externally and
 *  no editor rebuild carries the new content. */
export function clearDrawingSvgCache(): void {
  drawingSvgCache.clear();
}

function themeMode(): string {
  return typeof document !== "undefined"
    ? (document.documentElement.dataset.themeMode ?? "dark")
    : "dark";
}

export const drawingBlockSpec: BlockWidgetSpec<string> = {
  id: "drawing",
  // `probe.info` is the wikilink target, prefixed with `!` for embeds.
  claim: (probe) =>
    probe.node === "WikiLink" &&
    !probe.raw &&
    probe.info.startsWith("!") &&
    isDrawingPath(probe.info.slice(1)),
  // The embed starts at `!`, one position before the WikiLink node.
  span: (source) => ({ from: source.from - 1, to: source.to }),
  // The group only registers this spec when `getDrawingSvg` is injected, so a
  // surface without the capability keeps the embed handler's link chip.
  fetch: (source, host) => {
    const path = source.info.slice(1);
    if (!path || !host.getDrawingSvg) return null;
    const key = `drawing:${drawingSvgCache.version}:${themeMode()}:${path}`;
    const cached = drawingSvgCache.get(key);
    if (cached !== undefined) return { key, load: () => Promise.resolve(cached) };
    return {
      key,
      load: async () => {
        const svg = await host.getDrawingSvg!(path);
        if (!svg) throw new Error(`Drawing not found: ${path}`);
        drawingSvgCache.set(key, svg);
        return svg;
      },
    };
  },
  height: () => -1,
  events: "own",
  reveal: "never",
  mount: (source, ui) => {
    const path = source.info.slice(1);
    const wrapper = document.createElement("div");
    wrapper.className = "cm-embed-drawing";

    // No hover chrome on the drawing embed: clicking it already opens the
    // drawing, and a `<>` toggle would reveal Excalidraw JSON rather than
    // something a reader edits. Table/asset/DQL widgets keep both buttons.
    const holder = document.createElement("div");
    holder.className = "cm-embed-drawing-svg";
    holder.style.display = "none";
    holder.addEventListener("click", (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      e.stopPropagation();
      ui.host.openLink?.(path, { split: true });
    });
    holder.addEventListener("dblclick", (e) => {
      e.preventDefault();
      e.stopPropagation();
      ui.host.openLink?.(path, { split: false });
    });

    const placeholder = document.createElement("div");
    placeholder.className = "cm-embed-drawing-loading";
    placeholder.textContent = "Loading drawing…";
    wrapper.append(placeholder, holder);

    const paint = (state: typeof ui.state) => {
      if (state.status === "ready") {
        holder.innerHTML = state.value;
        holder.style.display = "";
        placeholder.remove();
        ui.measure();
        return;
      }
      if (state.status === "error") {
        holder.style.display = "none";
        placeholder.classList.remove("cm-embed-drawing-loading");
        placeholder.classList.add("cm-embed-drawing-missing");
        placeholder.textContent = `Drawing not found: ${path}`;
      }
    };
    paint(ui.state);

    return {
      el: wrapper,
      update(_source, next) {
        paint(next.state);
      },
    };
  },
};

/** Theme for drawing embeds. */
export const DRAWING_WIDGET_THEME = EditorView.baseTheme({
  // Invariant: no vertical margin on block widgets — use padding so CM6 HeightMap tracks geometry.
  ".cm-embed-drawing": {
    position: "relative",
    margin: "0",
    padding: "8px 0",
    borderRadius: "8px",
    overflow: "hidden",
  },
  ".cm-embed-drawing-svg": {
    cursor: "pointer",
  },
  ".cm-drawing-edit-btn": {
    position: "absolute",
    top: "6px",
    right: "32px",
    width: "22px",
    height: "22px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "var(--sat-surface-2, rgba(255,255,255,0.06))",
    color: "var(--sat-text-muted, #94a3b8)",
    border: "1px solid var(--sat-layout-border, rgba(255,255,255,0.1))",
    borderRadius: "4px",
    cursor: "pointer",
    opacity: "0",
    transition: "opacity 150ms ease, background 150ms ease",
    zIndex: "5",
  },
  ".cm-embed-drawing:hover .cm-drawing-edit-btn": {
    opacity: "1",
  },
  ".cm-drawing-edit-btn:hover": {
    background: "var(--sat-surface-3, rgba(255,255,255,0.12))",
    color: "var(--sat-text-primary, #fff)",
  },
  ".cm-embed-drawing-svg svg": {
    width: "100%",
    height: "auto",
    display: "block",
  },
  ".cm-embed-drawing-loading": {
    padding: "16px",
    fontSize: "var(--sat-type-compact)",
    letterSpacing: "var(--sat-type-compact-tracking)",
    opacity: "0.6",
  },
  ".cm-embed-drawing-missing": {
    padding: "8px 12px",
    fontSize: "var(--sat-type-compact)",
    letterSpacing: "var(--sat-type-compact-tracking)",
    color: "var(--sat-text-muted, #94a3b8)",
    borderLeft: "2px solid var(--sat-state-warning, #f59e0b)",
  },
});
