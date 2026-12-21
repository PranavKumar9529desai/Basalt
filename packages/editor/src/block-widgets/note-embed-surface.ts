/**
 * The nested read-only surface of a note embed: the existing reading
 * extension stack (`readingExtensions`, the same child-view setup as the hover
 * preview) mounted in a wrapper, with the embedded note as its link, hover and
 * recursion context. No second Markdown renderer and no new reading config.
 */
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView, ViewPlugin } from "@codemirror/view";
import { codeFolding } from "@codemirror/language";
import { readingExtensions } from "../reading-surface";
import { calloutFoldOwnership } from "../preview/callouts";
import { foldIndicatorExtension } from "../preview/fold-indicator";
import { renderModeReading } from "../preview/render-mode";
import {
  subpathFlashField,
  subpathFlashTheme,
  subpathResolverFacet,
} from "../preview/subpath";
import { linkHoverPlugin } from "../syntax/link-hover-plugin";
import { blockHostFacet, type BlockHost } from "./contract";
import { childEmbedContext } from "./note-embed-target";

export interface NoteEmbedSurfaceOptions {
  host: BlockHost;
  /** Resolved vault path of the embedded note. */
  path: string;
  /** Markdown to render (whole body or one resolved section). */
  text: string;
  /** Widget specs the nested reading surface needs for recursive embeds. */
  extraExtensions?: Extension[];
}

/**
 * Embedded task checkboxes are read-only in this slice. They keep their checked
 * state and label for assistive technology but are removed from the tab order
 * and marked disabled, instead of looking interactive and swallowing clicks.
 */
function markInertTaskCheckboxes(view: EditorView): void {
  for (const input of view.contentDOM.querySelectorAll<HTMLInputElement>(
    ".cm-task-checkbox-input",
  )) {
    input.disabled = true;
    input.setAttribute("aria-disabled", "true");
    input.tabIndex = -1;
  }
}

const inertTaskCheckboxPlugin = ViewPlugin.fromClass(
  class {
    constructor(private readonly view: EditorView) {
      queueMicrotask(() => markInertTaskCheckboxes(this.view));
    }

    update(): void {
      // Fold/unfold can mount a checkbox widget without a document change;
      // queue after the view has applied this update's DOM.
      queueMicrotask(() => markInertTaskCheckboxes(this.view));
    }
  },
);

/**
 * Mount the embedded note's reading surface into `parent`. The returned view
 * is owned by the caller: destroy it with the widget.
 */
export function createNoteEmbedSurface(
  parent: HTMLElement,
  { host, path, text, extraExtensions = [] }: NoteEmbedSurfaceOptions,
): EditorView {
  const openLink: Parameters<typeof readingExtensions>[0]["onOpenLink"] = (
    link,
    options,
  ) => {
    const resolved = host.findLinkTarget?.(link, path);
    if (resolved) {
      if (host.openLinkFrom) host.openLinkFrom(resolved.path, path, options);
      else host.openLink?.(resolved.path, options);
      return;
    }
    if (host.openLinkFrom) host.openLinkFrom(link, path, options);
    else host.openLink?.(link, options);
  };

  const extensions: Extension[] = [
    ...readingExtensions({
      onOpenLink: openLink,
      onOpenTag: host.openTag,
      openExternalLink: host.openExternalLink,
      onHoverLink: host.onHoverLink,
      onHoverLeave: host.onHoverLeave,
      onDismissHover: host.onDismissHover,
      resolveAsset: host.resolveAsset
        ? (target: string) => host.resolveAsset!(target, path)
        : undefined,
      resolveLinkTargetKind: (target) =>
        host.findLinkTarget?.(target, path)?.type ??
        host.linkTargetKind?.(target, path) ??
        "unresolved",
      getDrawingSvg: host.getDrawingSvg
        ? (drawing: string) => host.getDrawingSvg!(drawing, path)
        : undefined,
      parseFrontmatter: host.frontmatter?.parse,
      runQuery: host.runQuery,
      runTasksQuery: host.runTasksQuery,
      isMermaidTrusted: host.isMermaidTrusted,
      trustMermaidVault: host.trustMermaidVault,
    }, extraExtensions),
    renderModeReading,
    EditorState.readOnly.of(true),
    EditorView.editable.of(false),
    // Embedded prose is a document inside the host note, not a second textbox
    // nested in the host editor's textbox role.
    EditorView.contentAttributes.of({ role: "document" }),
    // Inner folds reuse the same fold authority as the reading view; their
    // state lives in this nested EditorState, not in the source note's.
    codeFolding(),
    ...foldIndicatorExtension,
    calloutFoldOwnership,
    inertTaskCheckboxPlugin,
    // The capabilities readingExtensions has no config slot for: this surface
    // resolves links and reads nested notes as the EMBEDDED note, and carries
    // the recursion context into deeper embeds.
    blockHostFacet.of({
      sourcePath: () => path,
      findLinkTarget: (target, sourcePath) =>
        host.findLinkTarget?.(target, sourcePath ?? path),
      resolveAsset: host.resolveAsset
        ? (target, sourcePath) =>
            host.resolveAsset!(target, sourcePath ?? path)
        : undefined,
      getDrawingSvg: host.getDrawingSvg
        ? (drawing, sourcePath) =>
            host.getDrawingSvg!(drawing, sourcePath ?? path)
        : undefined,
      linkTargetKind: host.linkTargetKind
        ? (target, sourcePath) =>
            host.linkTargetKind!(target, sourcePath ?? path)
        : undefined,
      readNoteText: host.readNoteText,
      resolveSubpath: host.resolveSubpath,
      openLinkFrom: host.openLinkFrom,
      openLinkToEdit: host.openLinkToEdit,
      noteEmbedContext: childEmbedContext(host, path),
    }),
    // Links inside keep normal hover previews, resolved as the embedded note.
    linkHoverPlugin({
      onHoverLink: (hover) => {
        const resolved = host.findLinkTarget?.(hover.target, path);
        host.onHoverLink?.(resolved ? { ...hover, target: resolved.path } : hover);
      },
      onHoverLeave: host.onHoverLeave,
      onDismissHover: host.onDismissHover,
    }),
    ...(host.resolveSubpath
      ? [
          subpathResolverFacet.of(host.resolveSubpath),
          subpathFlashField,
          subpathFlashTheme,
        ]
      : []),
  ];

  const view = new EditorView({
    state: EditorState.create({ doc: text, extensions }),
    parent,
  });

  // Checkboxes in an embed are read-only: the reading surface renders the
  // interactive widget, so its click is stopped before the controller sees it.
  view.dom.addEventListener(
    "click",
    (event) => {
      const target = event.target as HTMLElement | null;
      if (!target?.closest(".cm-task-checkbox-input")) return;
      event.preventDefault();
      event.stopPropagation();
    },
    true,
  );

  return view;
}
