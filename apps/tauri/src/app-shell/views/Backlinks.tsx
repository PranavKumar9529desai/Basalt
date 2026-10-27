import { BacklinksView as BacklinksList } from "../../features/vault";
import { useBacklinkPanel, useWorkspaceActions } from "../../shared";

/**
 * Backlinks view — the right dock's registered view (ADR-011).
 *
 * Shell glue only: all orchestration (dock visibility gating, pin freeze,
 * linked/unlinked queries) lives in `shared/useBacklinkPanel`, so this file
 * never touches the tabs or vault features directly.
 */
export function BacklinksView() {
  const panel = useBacklinkPanel();
  const { openNote } = useWorkspaceActions();

  return (
    <BacklinksList
      backlinks={panel.backlinks}
      unlinkedMentions={panel.unlinkedMentions}
      unlinkedExpanded={panel.unlinkedExpanded}
      onToggleUnlinked={panel.toggleUnlinked}
      onOpenNote={(path, line) => openNote(path, line)}
      onLinkMention={panel.onLinkMention}
    />
  );
}
