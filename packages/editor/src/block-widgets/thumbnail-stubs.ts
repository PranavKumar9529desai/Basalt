import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createIconSvg, type GlyphName } from "@workspace/ui/components/icons";
import { BUILTIN_BLOCK_LANGUAGES } from "../syntax/block-language-data";
import { blockWidgetSpecsFacet, type BlockWidgetSpec } from "./registry";

interface ThumbnailStubMeta {
  readonly label: string;
  readonly icon: GlyphName;
}

const THUMBNAIL_STUB_META: Readonly<Record<string, ThumbnailStubMeta>> = {
  dql: { label: "Dataview query", icon: "table" },
  tasks: { label: "Tasks query", icon: "checkbox" },
  mermaid: { label: "Mermaid diagram", icon: "graph" },
};

export const THUMBNAIL_STUB_THEME = EditorView.baseTheme({
  ".cm-thumbnail-block-stub": {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    margin: "0",
    padding: "8px 12px",
    borderRadius: "var(--sat-radius-sm, 4px)",
    border: "1px solid var(--sat-layout-border)",
    backgroundColor: "var(--sat-surface-2)",
    color: "var(--sat-text-muted)",
    fontFamily: "var(--sat-font-sans, inherit)",
    fontSize: "0.85em",
    lineHeight: "1.2",
    boxSizing: "border-box",
  },
  ".cm-thumbnail-block-stub-icon": {
    display: "inline-flex",
    alignItems: "center",
    flexShrink: "0",
    opacity: "0.75",
  },
  ".cm-thumbnail-block-stub-label": {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontWeight: "500",
  },
});

function createThumbnailStubSpec(
  id: string,
  nodeName: string,
  meta: ThumbnailStubMeta,
): BlockWidgetSpec<void> {
  return {
    id,
    claim: (probe) => probe.node === nodeName,
    height: () => 36,
    editTrigger: "explicit",
    events: "own",
    mount: () => {
      const el = document.createElement("div");
      el.className = "cm-thumbnail-block-stub";
      el.dataset.thumbnailBlock = id;

      const icon = document.createElement("span");
      icon.className = "cm-thumbnail-block-stub-icon";
      icon.setAttribute("aria-hidden", "true");
      const glyph = createIconSvg(meta.icon, { size: 14, stroke: 2 });
      if (glyph) icon.appendChild(glyph);

      const label = document.createElement("span");
      label.className = "cm-thumbnail-block-stub-label";
      label.textContent = meta.label;

      el.append(icon, label);
      return { el };
    },
  };
}

/**
 * Compact static placeholder extensions for heavy async block widgets
 * (DQL queries, task queries, Mermaid diagrams) used in miniature note
 * thumbnails without firing background IPC queries or loading Pele.
 */
export function thumbnailBlockStubExtensions(): Extension[] {
  return [
    THUMBNAIL_STUB_THEME,
    ...BUILTIN_BLOCK_LANGUAGES.map((language) => {
      const meta = THUMBNAIL_STUB_META[language.id] ?? {
        label: language.id,
        icon: "code" as const,
      };
      return blockWidgetSpecsFacet.of(
        createThumbnailStubSpec(language.id, language.nodeName, meta),
      );
    }),
  ];
}
