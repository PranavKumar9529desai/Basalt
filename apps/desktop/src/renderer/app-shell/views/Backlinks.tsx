import { useEffect, useState, useSyncExternalStore } from "react";
import { BacklinksView as BacklinksList } from "../../features/vault";
import type {
  PanelAppLike,
  PanelLeafLike,
} from "../../shared/hooks/useLinkPanel";
import { BacklinksPanelController } from "./BacklinksView.native";

/**
 * Backlinks view — the right dock's registered view (ADR-011).
 *
 * Thin React compatibility wrapper until shared registration wiring (#647)
 * mounts the native `BasaltView` directly. All orchestration (visibility-
 * gated pulls from the App hub, pin freeze, linked/unlinked queries) lives
 * in the native controller.
 */
export function BacklinksView({
  leaf,
  app,
}: { leaf?: PanelLeafLike | null; app?: PanelAppLike | null } = {}) {
  const [controller] = useState(() => new BacklinksPanelController());
  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );
  useEffect(() => {
    controller.start();
    return () => controller.dispose();
  }, [controller]);
  useEffect(() => {
    controller.update(app, leaf);
  });

  return (
    <BacklinksList
      backlinks={snapshot.backlinks}
      loading={snapshot.loading}
      loadError={snapshot.loadError}
      unlinkedMentions={snapshot.unlinkedMentions}
      unlinkedExpanded={snapshot.unlinkedExpanded}
      onToggleUnlinked={controller.toggleUnlinked}
      onOpenNote={controller.handleOpenNote}
      onLinkMention={controller.handleLinkMention}
    />
  );
}
