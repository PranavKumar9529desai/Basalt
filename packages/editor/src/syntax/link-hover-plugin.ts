import { ViewPlugin, type ViewUpdate, type EditorView } from "@codemirror/view";
import { blockHostFacet } from "../block-widgets/contract";

export interface LinkHoverTarget {
  target: string;
  subpath?: string;
  anchorEl: HTMLElement;
  event: MouseEvent;
  /** Note the hovered link was written in, when the surface knows one:
   *  relative targets and the preview's own links resolve against it. */
  sourcePath?: string;
}

export interface LinkHoverPluginConfig {
  onHoverLink?: (hover: LinkHoverTarget) => void;
  onHoverLeave?: (anchorEl: HTMLElement) => void;
  onDismissHover?: () => void;
  dwellTime?: number;
}

/**
 * Native DOM-delegated link hover detection plugin (Obsidian-parity).
 *
 * Replaces CodeMirror's coordinate-based `hoverTooltip` with DOM event delegation
 * on `.cm-live-wikilink` / `[data-link-target]`. Immune to sub-pixel mouse jitter,
 * Lezer AST boundary bias, and Live Preview mark hiding coordinate offsets.
 */
export function linkHoverPlugin(config: LinkHoverPluginConfig = {}) {
  const dwellTime = config.dwellTime ?? 300;

  return ViewPlugin.fromClass(
    class {
      private timer: number | null = null;
      private activeAnchor: HTMLElement | null = null;

      constructor(readonly view: EditorView) {
        view.scrollDOM.addEventListener("scroll", this.handleScroll, {
          passive: true,
        });
      }

      update(update: ViewUpdate) {
        if (update.docChanged) {
          this.clearTimer();
          config.onDismissHover?.();
        }
      }

      destroy() {
        this.view.scrollDOM.removeEventListener("scroll", this.handleScroll);
        this.clearTimer();
        config.onDismissHover?.();
      }

      private clearTimer() {
        if (this.timer !== null) {
          window.clearTimeout(this.timer);
          this.timer = null;
        }
        this.activeAnchor = null;
      }

      handleMouseOver = (event: MouseEvent) => {
        const target = event.target as HTMLElement | null;
        if (!target) return;
        const linkEl = target.closest<HTMLElement>(
          ".cm-live-wikilink, [data-link-target]",
        );
        if (!linkEl) return;

        // Ignore internal transitions between descendant nodes (e.g. bold/mark formatting)
        if (
          event.relatedTarget &&
          linkEl.contains(event.relatedTarget as Node)
        ) {
          return;
        }
        if (this.activeAnchor === linkEl) {
          return;
        }

        const linkTarget =
          linkEl.dataset.linkTarget || linkEl.getAttribute("data-link-target");
        if (!linkTarget) return;

        const subpath =
          linkEl.dataset.linkSubpath ||
          linkEl.getAttribute("data-link-subpath") ||
          undefined;

        this.clearTimer();
        this.activeAnchor = linkEl;

        const trigger = () => {
          config.onHoverLink?.({
            target: linkTarget,
            subpath,
            anchorEl: linkEl,
            event,
            sourcePath:
              this.view.state.facet(blockHostFacet)?.sourcePath?.() ??
              undefined,
          });
        };

        // If modifier key (Cmd/Ctrl) is pressed, show immediately
        if (event.ctrlKey || event.metaKey) {
          trigger();
        } else {
          this.timer = window.setTimeout(trigger, dwellTime);
        }
      };

      handleMouseOut = (event: MouseEvent) => {
        const target = event.target as HTMLElement | null;
        if (!target) return;
        const linkEl = target.closest<HTMLElement>(
          ".cm-live-wikilink, [data-link-target]",
        );
        if (!linkEl) return;

        // Ignore internal transitions between descendant nodes
        if (
          event.relatedTarget &&
          linkEl.contains(event.relatedTarget as Node)
        ) {
          return;
        }

        this.clearTimer();
        config.onHoverLeave?.(linkEl);
      };

      handleScroll = () => {
        config.onDismissHover?.();
      };
    },
    {
      eventHandlers: {
        mouseover(event) {
          this.handleMouseOver(event);
        },
        mouseout(event) {
          this.handleMouseOut(event);
        },
      },
    },
  );
}
