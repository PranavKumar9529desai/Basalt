import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from "react";
import { Icon } from "@workspace/ui/components/icons";
import { basename, dirname } from "@workspace/utils";
import { DocumentPreview } from "@workspace/views/react";
import type { MatchRow as MatchRowData } from "../lib/resultRows";
import type { PreviewDeps } from "../types";
import { LeafIcon } from "./LeafIcon";
import { PreviewView } from "./PreviewView";
import { SearchEmptyPane } from "./SearchEmptyPane";

interface SearchPreviewPaneProps {
  previewRef: RefObject<HTMLDivElement | null>;
  selectedMatch: MatchRowData | undefined;
  query: string;
  previewPath: string | null;
  previewText: string | null;
  isPreviewLoading: boolean;
  previewError: string | null;
  previewDeps: PreviewDeps;
  onKeyDown: (e: ReactKeyboardEvent) => void;
}

export function SearchPreviewPane({
  previewRef,
  selectedMatch,
  query,
  previewPath,
  previewText,
  isPreviewLoading,
  previewError,
  previewDeps,
  onKeyDown,
}: SearchPreviewPaneProps) {
  const folder = selectedMatch ? dirname(selectedMatch.file.path) : "";
  const fileName = selectedMatch ? basename(selectedMatch.file.path) : "";

  return (
    <div className="flex flex-col min-h-0">
      {/* Quiet header with folder breadcrumb and file name */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-3 px-5">
        <div className="flex items-center gap-1.5 sat-type-compact text-[var(--sat-text-muted)] truncate min-w-0">
          {selectedMatch && (
            <LeafIcon
              path={selectedMatch.file.path}
              leafKind={selectedMatch.file.leafKind}
              className="size-3.5 shrink-0 text-[var(--sat-text-muted)]"
            />
          )}
          {selectedMatch ? (
            <span className="truncate">
              {folder && (
                <span className="text-[var(--sat-text-muted)]">
                  {folder.split("/").join(" / ")}
                  {" / "}
                </span>
              )}
              <span className="text-[var(--sat-text-primary)] font-medium">
                {fileName}
              </span>
            </span>
          ) : (
            <span className="truncate">Preview</span>
          )}
        </div>
        {selectedMatch && selectedMatch.match.lineNumber > 0 && (
          <span className="shrink-0 font-mono sat-type-micro tabular-nums text-[var(--sat-text-muted)]">
            Line {selectedMatch.match.lineNumber}
          </span>
        )}
      </div>

      {/* Preview Document View */}
      {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions -- Keyboard-driven preview pane is a Tab stop */}
      <div
        ref={previewRef}
        // Preview is a Tab stop so the keyboard cycle covers all three panes.
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the preview pane is part of the three-pane Tab cycle by design
        tabIndex={0}
        aria-live="polite"
        aria-label="Search preview"
        onKeyDown={onKeyDown}
        className="overflow-hidden flex-1 min-h-0 relative focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]"
      >
        {previewError ? (
          <SearchEmptyPane
            icon={<Icon name="file-search" className="size-8" />}
            text={previewError}
          />
        ) : !selectedMatch ? (
          <SearchEmptyPane
            icon={<Icon name="file-search" className="size-8" />}
            text="Select a match to preview"
          />
        ) : isPreviewLoading ||
          previewPath !== selectedMatch.file.path ||
          previewText === null ? (
          <SearchEmptyPane
            icon={<Icon name="file-search" className="size-8" />}
            text="Loading preview…"
          />
        ) : (
          <div className="absolute inset-0">
            <DocumentPreview
              path={selectedMatch.file.path}
              variant="full"
              leafKind={selectedMatch.file.leafKind}
              rawContent={previewText}
              focus={{
                query,
                matchLine: selectedMatch.match.lineNumber,
                matchText: selectedMatch.match.text,
              }}
              renderMarkdown={() => (
                <PreviewView
                  text={previewText}
                  path={selectedMatch.file.path}
                  matchLine={selectedMatch.match.lineNumber}
                  highlights={selectedMatch.match.highlights}
                  deps={previewDeps}
                />
              )}
            />
          </div>
        )}
      </div>
    </div>
  );
}
