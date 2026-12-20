/**
 * Remote-image chip — the live-preview surface for a `![](https://…)` the
 * renderer must not load.
 *
 * Production `img-src` has no `https:`, so an un-materialized remote image
 * cannot render in place. The only egress is the chip's one explicit action:
 * the injected `materializeRemoteImage` facet fetches through the host's
 * allowlisted media path and returns a vault path, which this widget rewrites
 * to `![[path|alt|size]]`. Nothing here performs I/O; `packages/editor` stays
 * pure and the feature layer owns the fetch.
 */
import { EditorView, WidgetType } from "@codemirror/view";
import type { EditorState } from "@codemirror/state";
import {
  embedFieldsFor,
  type EmbedDimensions,
} from "../input/embed-utils";
import type { EmbedField } from "../input/embed-contract";
import { materializeRemoteImageFacet } from "../facets";
import {
  WIDGET_SELECTION_CLASS,
  setWidgetSpan,
  syncWidgetSelection,
} from "../input/widget-selection-overlay";

/** Class applied to the remote-image chip. */
const REMOTE_IMAGE_CLASS = "cm-remote-image";

export const REMOTE_IMAGE_THEME = EditorView.baseTheme({
  [`.${REMOTE_IMAGE_CLASS}`]: {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    padding: "1px 8px",
    border: "1px solid var(--sat-layout-border, #334155)",
    borderRadius: "999px",
    backgroundColor: "var(--sat-surface-2, #0f172a)",
    color: "var(--sat-text-muted, #94a3b8)",
    fontSize: "0.8em",
    lineHeight: "1.5",
    verticalAlign: "baseline",
    cursor: "pointer",
    whiteSpace: "nowrap",
    maxWidth: "100%",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  [`.${REMOTE_IMAGE_CLASS}:hover`]: {
    backgroundColor: "var(--sat-surface-3, #1e293b)",
    color: "var(--sat-text-primary, #e2e8f0)",
  },
  [`.${REMOTE_IMAGE_CLASS}.is-busy`]: {
    opacity: "0.7",
    cursor: "progress",
  },
  [`.${REMOTE_IMAGE_CLASS} .cm-remote-image-action`]: {
    color: "var(--sat-accent-primary, #3b82f6)",
    fontWeight: "600",
  },
});

/** The URL's host, or the URL itself when it does not parse (never throws). */
function remoteHost(url: string): string {
  try {
    return new URL(url).hostname || url;
  } catch {
    return url;
  }
}

/** `![[path|alt|width]]`, dropping characters the embed grammar cannot carry. */
function remoteEmbedMarkdown(
  path: string,
  dimensions: EmbedDimensions,
  alt: string,
): string {
  const caption = (dimensions.alt ?? alt).replace(/[|[\]]/g, "").trim();
  const size = dimensions.width
    ? `${dimensions.width}${dimensions.height ? `x${dimensions.height}` : ""}`
    : "";
  return `![[${[path, caption, size].filter(Boolean).join("|")}]]`;
}

/**
 * A remote image the note references but the renderer must not load: the
 * production `img-src` has no `https:`, so `<img src="https://…">` is blocked.
 * The chip shows the host and one explicit action that asks the host to fetch
 * the image into the vault (allowlisted hosts only) and rewrites the Markdown
 * to the vault embed — no render-time egress.
 */
export class RemoteImageChipWidget extends WidgetType {
  /** Non-kernel embed that still participates in the keyboard layer (select,
   *  arrow-exit, Space is consumed with no surface to open). */
  readonly embedSelectable = true;

  constructor(
    private readonly url: string,
    private readonly alt: string,
    private readonly dimensions: EmbedDimensions,
    public readonly from: number,
    public readonly to: number,
    private readonly selected: boolean = false,
  ) {
    super();
  }

  /** Position is not identity: CM reuses a widget for the same construct. */
  eq(other: RemoteImageChipWidget): boolean {
    return (
      this.url === other.url &&
      this.alt === other.alt &&
      this.selected === other.selected &&
      this.to - this.from === other.to - other.from &&
      this.dimensions.width === other.dimensions.width &&
      this.dimensions.height === other.dimensions.height
    );
  }

  /** Keep selection styling on the reused DOM (the chip's Save action holds
   *  in-flight state that a rebuild would drop). */
  updateDOM(dom: HTMLElement): boolean {
    if (dom.dataset.remoteUrl !== this.url) return false;
    dom.classList.toggle(WIDGET_SELECTION_CLASS, this.selected);
    setWidgetSpan(dom, this.from, this.to);
    return true;
  }

  /** The markdown image's alt (alias/size) and URL segments; the chip exposes
   *  them so Enter/Tab can edit the source before the image is materialized. */
  fields(state: EditorState): EmbedField[] {
    return embedFieldsFor(state, this.from, this.to);
  }

  toDOM(view: EditorView): HTMLElement {
    const host = remoteHost(this.url);
    const el = document.createElement("span");
    el.className = REMOTE_IMAGE_CLASS;
    el.dataset.remoteUrl = this.url;
    setWidgetSpan(el, this.from, this.to);
    syncWidgetSelection(el, view.state, this.from, this.to);
    el.classList.toggle(WIDGET_SELECTION_CLASS, this.selected);
    el.setAttribute("role", "button");
    el.tabIndex = 0;
    el.title = `${this.url} — remote images are not loaded in place`;

    const icon = document.createElement("span");
    icon.textContent = "🖼";
    el.appendChild(icon);

    const label = document.createElement("span");
    label.textContent = host;
    el.appendChild(label);

    const action = document.createElement("span");
    action.className = "cm-remote-image-action";
    action.textContent = "Save";
    el.appendChild(action);

    let busy = false;
    const fail = (text: string) => {
      busy = false;
      el.classList.remove("is-busy");
      action.textContent = text;
    };
    const run = () => {
      if (busy) return;
      const save = view.state.facet(materializeRemoteImageFacet);
      if (!save) {
        fail("Unavailable");
        return;
      }
      busy = true;
      el.classList.add("is-busy");
      action.textContent = "Saving…";
      void save(this.url, this.alt)
        .then((outcome) => {
          if ("path" in outcome) {
            // The fetch outlived the chip (note edited, switched, or closed):
            // a stale range must never be rewritten.
            if (!el.isConnected) return;
            let live: string;
            try {
              live = view.state.sliceDoc(this.from, this.to);
            } catch {
              return;
            }
            if (!live.includes(this.url)) {
              // The chip is still mounted but its text moved: say so instead of
              // freezing on "Saving…" forever.
              fail("Try again");
              el.title = `${this.url} — the note changed while saving`;
              return;
            }

            view.dispatch({
              changes: {
                from: this.from,
                to: this.to,
                insert: remoteEmbedMarkdown(
                  outcome.path,
                  this.dimensions,
                  this.alt,
                ),
              },
              userEvent: "paste.remote-image",
            });
            return;
          }
          if (outcome.error === "host-not-allowed") {
            fail("Host not allowed");
            el.title = `${this.url} — this host is not on the paste media allowlist`;
            return;
          }
          fail("Save failed");
          el.title = `${this.url} — the download failed; the URL was kept`;
        })
        .catch(() => fail("Save failed"));
    };

    el.addEventListener("click", (event) => {
      event.preventDefault();
      run();
    });
    el.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      run();
    });
    return el;
  }
}
