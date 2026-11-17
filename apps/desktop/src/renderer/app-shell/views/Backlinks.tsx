import { BacklinksView as BacklinksList } from "../../features/vault";
import { useBacklinkPanel } from "../../shared";
import { openNote } from "../../shared/actions/workspaceActions";

/**
 * Backlinks view — the right dock's registered view (ADR-011).
 *
 * Shell glue only: all orchestration (dock visibility gating, pin freeze,
 * linked/unlinked queries) lives in `shared/useBacklinkPanel`, so this file
 * never touches the tabs or vault features directly.
 */
export function BacklinksView() {
  const panel = useBacklinkPanel();

  return (
    <BacklinksList
      backlinks={panel.backlinks}
      loading={panel.loading}
      loadError={panel.loadError}
      unlinkedMentions={panel.unlinkedMentions}
      unlinkedExpanded={panel.unlinkedExpanded}
      onToggleUnlinked={panel.toggleUnlinked}
      onOpenNote={(path, line) => openNote(path, line)}
      onLinkMention={panel.onLinkMention}
    />
  );
}
