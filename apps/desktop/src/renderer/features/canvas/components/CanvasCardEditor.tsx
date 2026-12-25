import { useCallback, useContext, useEffect, useRef } from "react";
import { EditorState, Prec, type Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import {
  createEditorExtensions,
  readingExtensions,
  renderModeReading,
  type EditorConfig,
  type QueryResult,
} from "@workspace/editor";
import { expectSuccess, openUrl, suggestFiles, toLinkSuggestions } from "@workspace/platform";
import { type OpenNoteOptions } from "@workspace/app-api";
import { CanvasContext } from "../lib/CanvasContext";

export interface CanvasCardEditorProps {
  text: string;
  isEditing: boolean;
  /** Note (file card) or canvas file this markdown belongs to: scopes
   *  relative links, embeds and media. */
  sourcePath?: string;
  onCommit?: (newText: string) => void;
  onCancel?: () => void;
  className?: string;
}

/** Card-optimized theme: compact padding, responsive font, cursor styling. */
const CANVAS_CARD_THEME = EditorView.theme({
  "&": {
    height: "100%",
    fontSize: "var(--sat-editor-font-size, 13px)",
    backgroundColor: "transparent",
  },
  ".cm-scroller": {
    padding: "8px 10px",
    fontFamily: "var(--sat-font-sans, system-ui, sans-serif)",
    overflowY: "auto",
    overflowX: "hidden",
    cursor: "inherit",
  },
  ".cm-content": {
    padding: "0",
    maxWidth: "none",
    marginInline: "0",
    userSelect: "inherit",
  },
  ".cm-line": {
    maxWidth: "none",
    lineHeight: "1.5",
  },
  ".cm-cursor": {
    borderLeftColor: "var(--sat-accent-fill)",
  },
});

export function CanvasCardEditor({
  text,
  isEditing,
  sourcePath,
  onCommit,
  onCancel,
  className = "",
}: CanvasCardEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const latestTextRef = useRef(text);
  const onCommitRef = useRef(onCommit);
  const onCancelRef = useRef(onCancel);

  onCommitRef.current = onCommit;
  onCancelRef.current = onCancel;
  latestTextRef.current = text;

  const services = useContext(CanvasContext)?.viewContext ?? null;

  const onFetchLinks = useCallback(async (query: string) => {
    try {
      // Same suggester as the note editor and the quick switcher.
      const endpoints = services?.endpoints;
      if (!endpoints) return [];
      const suggestions = await suggestFiles(endpoints, {
        query,
        mode: "link",
        limit: 20,
      });
      return toLinkSuggestions(suggestions);
    } catch {
      return [];
    }
  }, [services?.endpoints]);

  const onFetchTags = useCallback(async (query: string) => {
    try {
      const endpoints = services?.endpoints;
      if (!endpoints) return [];
      return await endpoints.queries
        .autocomplete_tags({ prefix: query })
        .then(expectSuccess);
    } catch {
      return [];
    }
  }, [services?.endpoints]);

  const onOpenLink = useCallback(
    (target: string, from: string | undefined, options?: OpenNoteOptions) => {
      if (!services) return;
      const resolved = services.findLinkTarget?.(target, from);
      if (resolved?.type === "folder") services.revealFolder?.(resolved.path);
      else void services.openNote?.(resolved?.path ?? target, options);
    },
    [services],
  );

  const openExternalLink = useCallback((url: string) => {
    const endpoints = services?.endpoints;
    if (!endpoints) return;
    openUrl(endpoints, url).catch((err) => {
      console.error("[CanvasCardEditor] Failed to open external URL:", err);
    });
  }, [services?.endpoints]);

  const runQuery = useCallback(async (dql: string): Promise<QueryResult> => {
    const endpoints = services?.endpoints;
    if (!endpoints) return { columns: [], rows: [], total: 0 };
    return await endpoints.queries
      .run_query({ dql })
      .then(expectSuccess);
  }, [services?.endpoints]);

  const commit = useCallback(() => {
    if (viewRef.current) {
      const currentText = viewRef.current.state.doc.toString();
      onCommitRef.current?.(currentText);
    }
  }, []);

  const cancel = useCallback(() => {
    onCancelRef.current?.();
  }, []);

  const hasContent = Boolean(isEditing || text);

  // Mount/reconfigure EditorView when `isEditing` or content availability changes
  useEffect(() => {
    if (!containerRef.current) return;

    // Fast path: skip expensive CodeMirror 6 construction for empty read-only cards
    if (!hasContent) {
      if (viewRef.current) {
        viewRef.current.destroy();
        viewRef.current = null;
      }
      return;
    }

    // Build common configuration
    const editorConfig: EditorConfig = {
      onFetchLinks,
      onFetchTags,
      onOpenLink: (target, options) => onOpenLink(target, sourcePath, options),
      openExternalLink,
      runQuery,
      resolveAsset: services?.resolveAsset,
      resolveLinkTargetKind: (target, from) =>
        services?.findLinkTarget?.(target, from)?.type ?? "unresolved",
      getDrawingSvg: services?.getDrawingSvg,
      isMermaidTrusted: services?.isMermaidTrusted,
      trustMermaidVault: services?.trustMermaidVault,
      // The card's own note/canvas scopes relative targets; note embeds get
      // the same live-text read and subpath slicing the editor surfaces use.
      sourcePath: sourcePath ? () => sourcePath : undefined,
      findLinkTarget: services?.findLinkTarget,
      readNoteText: services?.readPreviewText
        ? (target) => services.readPreviewText!(target).catch(() => null)
        : undefined,
      openLinkFrom: (target, from, options) =>
        onOpenLink(target, from, options),
    };

    let extensions: Extension[];

    if (isEditing) {
      // Interactive edit mode
      const editKeymap = Prec.highest(
        keymap.of([
          {
            key: "Escape",
            run: () => {
              cancel();
              return true;
            },
          },
          {
            key: "Mod-Enter",
            run: () => {
              commit();
              return true;
            },
          },
        ]),
      );

      const updateListener = EditorView.updateListener.of((update) => {
        if (update.docChanged) {
          latestTextRef.current = update.state.doc.toString();
        }
      });

      extensions = [
        ...createEditorExtensions(editorConfig),
        CANVAS_CARD_THEME,
        editKeymap,
        updateListener,
      ];
    } else {
      // Read-only reading mode with all Basalt decorations
      extensions = [
        ...readingExtensions(editorConfig),
        renderModeReading,
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        CANVAS_CARD_THEME,
      ];
    }

    const state = EditorState.create({
      doc: latestTextRef.current,
      extensions,
    });

    const view = new EditorView({
      state,
      parent: containerRef.current,
    });

    viewRef.current = view;

    if (isEditing) {
      // Focus and place cursor at end
      view.focus();
      const len = view.state.doc.length;
      view.dispatch({ selection: { anchor: len, head: len } });
    }

    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [
    isEditing,
    hasContent,
    onFetchLinks,
    onFetchTags,
    onOpenLink,
    openExternalLink,
    runQuery,
    services,
    sourcePath,
    commit,
    cancel,
  ]);

  // Sync external text updates when not editing
  useEffect(() => {
    if (isEditing || !viewRef.current) return;
    const currentDoc = viewRef.current.state.doc.toString();
    if (currentDoc !== text) {
      viewRef.current.dispatch({
        changes: { from: 0, to: currentDoc.length, insert: text },
      });
    }
  }, [text, isEditing]);

  const handleBlur = useCallback(
    (e: React.FocusEvent) => {
      if (!isEditing) return;
      const relatedTarget = e.relatedTarget as HTMLElement | null;
      if (
        containerRef.current?.contains(relatedTarget) ||
        relatedTarget?.closest?.(".cm-tooltip-autocomplete")
      ) {
        return;
      }
      commit();
    },
    [isEditing, commit],
  );

  const handleKeyDownCapture = useCallback(
    (e: React.KeyboardEvent) => {
      if (isEditing) {
        // Prevent ReactFlow from intercepting Backspace/Delete/Space while editing
        e.stopPropagation();
        if (e.key === "Escape") {
          e.preventDefault();
          cancel();
        } else if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
          e.preventDefault();
          commit();
        }
      }
    },
    [isEditing, commit, cancel],
  );

  return (
    <div
      ref={containerRef}
      className={`${isEditing ? "nodrag nopan cursor-text" : "select-none cursor-grab active:cursor-grabbing"} nowheel w-full h-full min-h-0 overflow-hidden ${className}`}
      onBlur={handleBlur}
      onKeyDownCapture={handleKeyDownCapture}
      onPointerDownCapture={isEditing ? (e) => e.stopPropagation() : undefined}
    >
      {!hasContent && (
        <div className="p-2 sat-type-compact text-[var(--sat-text-muted)] italic select-none">
          Double-click to edit
        </div>
      )}
    </div>
  );
}
