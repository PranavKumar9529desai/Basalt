import { useCallback } from "react";
import { BacklinksView as BacklinksList } from "../../features/vault";
import { useBacklinkPanel } from "../../shared/hooks/useBacklinkPanel";
import type {
  PanelAppLike,
  PanelLeafLike,
} from "../../shared/hooks/useLinkPanel";
import { openNote } from "../../shared/actions/workspaceActions";

/**
 * Backlinks view — the right dock's registered view (ADR-011).
 *
 * Shell glue only: all orchestration (visibility-gated pull from the App
 * hub, pin freeze, linked/unlinked queries) lives in
 * `shared/useBacklinkPanel`, so this file never touches the tabs or vault
 * features directly.
 */
export function BacklinksView({
  leaf,
  app,
}: { leaf?: PanelLeafLike | null; app?: PanelAppLike | null } = {}) {
  const panel = useBacklinkPanel(leaf, app);
  const handleOpenNote = useCallback(
    (path: string, line?: number) =>
      line === undefined ? openNote(path) : openNote(path, line),
    [],
  );

  return (
    <BacklinksList
      backlinks={panel.backlinks}
      loading={panel.loading}
      loadError={panel.loadError}
      unlinkedMentions={panel.unlinkedMentions}
      unlinkedExpanded={panel.unlinkedExpanded}
      onToggleUnlinked={panel.toggleUnlinked}
      onOpenNote={handleOpenNote}
      onLinkMention={panel.onLinkMention}
    />
  );
}
