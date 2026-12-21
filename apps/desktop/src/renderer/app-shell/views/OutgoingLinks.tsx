import { useCallback } from "react";
import {
  OutgoingLinksView as OutgoingLinksList,
  type OutgoingLinkEntry,
  type OutgoingUnlinkedMatch,
} from "../../features/vault";
import { useOutgoingPanel } from "../../shared";
import type {
  PanelAppLike,
  PanelLeafLike,
} from "../../shared/hooks/useLinkPanel";
import {
  createNoteFromQuery,
  openNote,
} from "../../shared/actions/workspaceActions";

/**
 * Outgoing links view — the right dock's registered view (ADR-011).
 *
 * Shell glue only: orchestration (visibility-gated pull from the App hub,
 * pin freeze, the per-target resolution and the unlinked-mention scan)
 * lives in `shared/useOutgoingPanel`, so this file stays a thin renderer.
 */
export function OutgoingLinksView({
  leaf,
  app,
}: { leaf?: PanelLeafLike | null; app?: PanelAppLike | null } = {}) {
  const panel = useOutgoingPanel(leaf, app);
  const handleOpenLink = useCallback(
    async (entry: OutgoingLinkEntry): Promise<boolean> => {
      if (entry.resolvedPath) {
        openNote(entry.resolvedPath, entry.targetLine ?? undefined);
        return true;
      }
      // Unresolved target: Obsidian parity — create the note, then open it.
      // The result propagates so the panel can surface a failed create. The
      // source note scopes relative targets and same-folder creation.
      return createNoteFromQuery(entry.rawTarget, {
        sourcePath: panel.targetPath ?? undefined,
      });
    },
    [panel.targetPath],
  );
  const handleOpenMatch = useCallback(
    (match: OutgoingUnlinkedMatch) => {
      if (panel.targetPath) openNote(panel.targetPath, match.line);
    },
    [panel.targetPath],
  );

  return (
    <OutgoingLinksList
      links={panel.links}
      loading={panel.loading}
      loadError={panel.loadError}
      unlinkedMentions={panel.unlinkedMentions}
      unlinkedExpanded={panel.unlinkedExpanded}
      onToggleUnlinked={panel.toggleUnlinked}
      onOpenLink={handleOpenLink}
      onOpenMatch={handleOpenMatch}
      onLinkMatch={panel.onLinkMatch}
      targetPath={panel.targetPath}
    />
  );
}
