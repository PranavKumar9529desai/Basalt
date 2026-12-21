import { isDrawingPath } from "@workspace/ui";
import { createIconSvg } from "@workspace/ui/components/icons";
import { leafModeOrDefault } from "@workspace/utils";
import { EditorView } from "@codemirror/view";
import type { BlockWidgetSpec } from "./registry";
import { createBoundedCache } from "../lib/cache";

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
  height: () => 240,
  events: "own",
  editTrigger: "caret",
  editSessionKind: "drawing",
  previewWhileEditing: true,
  contentSpan: (source) => ({ from: source.from - 1, to: source.to }),
  mount: (source, ui) => {
    const path = source.info.slice(1);
    const wrapper = document.createElement("div");
    wrapper.className = "cm-embed-drawing";
    if (source.revealed) wrapper.setAttribute("aria-hidden", "true");

    const holder = document.createElement("div");
    holder.className = "cm-embed-drawing-svg";
    holder.style.display = "none";
    if (!source.revealed) {
      let clickTimer: ReturnType<typeof setTimeout> | null = null;
      const clearClickTimer = () => {
        if (clickTimer !== null) {
          clearTimeout(clickTimer);
          clickTimer = null;
        }
      };
      ui.onDispose(clearClickTimer);
      holder.addEventListener("click", (e) => {
        const mode = leafModeOrDefault(e);
        e.preventDefault();
        e.stopPropagation();
        if (source.mode !== "live" || mode !== "current") {
          clearClickTimer();
          ui.host.openLink?.(path, { mode });
          return;
        }
        clearClickTimer();
        clickTimer = setTimeout(() => {
          clickTimer = null;
          if (ui.openEditSession) ui.openEditSession();
          else ui.reveal();
        }, 220);
      });
      holder.addEventListener("dblclick", (e) => {
        clearClickTimer();
        e.preventDefault();
        e.stopPropagation();
        ui.host.openLink?.(path, { mode: "current" });
      });
    }

    const placeholder = document.createElement("div");
    placeholder.className = "cm-embed-drawing-loading";
    placeholder.textContent = "Loading drawing…";
    wrapper.append(placeholder, holder);

    if (source.mode === "live" && !source.revealed) {
      const openBtn = document.createElement("button");
      openBtn.type = "button";
      openBtn.className = "cm-embed-drawing-open";
      openBtn.setAttribute("aria-label", "Open drawing to edit");
      openBtn.replaceChildren(
        createIconSvg("pencil", { size: 14, stroke: 2 }) ??
          document.createDocumentFragment(),
      );
      openBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        ui.host.openLink?.(path, { mode: leafModeOrDefault(e) });
      });
      wrapper.appendChild(openBtn);
    }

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
  ".cm-embed-drawing-open": {
    position: "absolute",
    top: "6px",
    right: "6px",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: "24px",
    height: "24px",
    padding: "0",
    border: "1px solid var(--sat-layout-border)",
    borderRadius: "var(--sat-radius-sm, 4px)",
    background: "var(--sat-surface-2)",
    color: "var(--sat-text-muted)",
    cursor: "pointer",
    opacity: "0",
    pointerEvents: "none",
    transition: "opacity 150ms ease",
    zIndex: "5",
  },
  ".cm-embed-drawing:hover .cm-embed-drawing-open, .cm-embed-drawing-open:focus-visible":
    {
      opacity: "1",
      pointerEvents: "auto",
    },
  ".cm-embed-drawing-open:hover": {
    background: "var(--sat-surface-3)",
    color: "var(--sat-text-primary)",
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
