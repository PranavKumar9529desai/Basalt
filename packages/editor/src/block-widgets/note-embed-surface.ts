/**
 * The nested read-only surface of a note embed: the existing reading
 * extension stack (`readingExtensions`, the same child-view setup as the hover
 * preview) mounted in a wrapper, with the embedded note as its link, hover and
 * recursion context. No second Markdown renderer and no new reading config.
 */
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { readingExtensions } from "../editor";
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
}

/**
 * Mount the embedded note's reading surface into `parent`. The returned view
 * is owned by the caller: destroy it with the widget.
 */
export function createNoteEmbedSurface(
  parent: HTMLElement,
  { host, path, text }: NoteEmbedSurfaceOptions,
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
      resolveAsset: host.resolveAsset,
      resolveLinkTargetKind: (target) =>
        host.findLinkTarget?.(target, path)?.type ??
        host.linkTargetKind?.(target) ??
        "unresolved",
      getDrawingSvg: host.getDrawingSvg,
      parseFrontmatter: host.frontmatter?.parse,
      runQuery: host.runQuery,
      runTasksQuery: host.runTasksQuery,
      isMermaidTrusted: host.isMermaidTrusted,
      trustMermaidVault: host.trustMermaidVault,
    }),
    renderModeReading,
    EditorState.readOnly.of(true),
    EditorView.editable.of(false),
    // The capabilities readingExtensions has no config slot for: this surface
    // resolves links and reads nested notes as the EMBEDDED note, and carries
    // the recursion context into deeper embeds.
    blockHostFacet.of({
      sourcePath: () => path,
      findLinkTarget: (target, sourcePath) =>
        host.findLinkTarget?.(target, sourcePath ?? path),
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
