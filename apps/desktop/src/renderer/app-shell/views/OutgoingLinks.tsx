import { useEffect, useState, useSyncExternalStore } from "react";
import { OutgoingLinksView as OutgoingLinksList } from "../../features/vault";
import type {
  PanelAppLike,
  PanelLeafLike,
} from "../../shared/hooks/useLinkPanel";
import { OutgoingPanelController } from "./OutgoingLinksView.native";

/**
 * Outgoing links view — the right dock's registered view (ADR-011).
 *
 * Thin React compatibility wrapper until shared registration wiring (#647)
 * mounts the native `BasaltView` directly. All orchestration (visibility-
 * gated pulls from the App hub, pin freeze, per-target resolution and the
 * unlinked-mention scan) lives in the native controller.
 */
export function OutgoingLinksView({
  leaf,
  app,
}: { leaf?: PanelLeafLike | null; app?: PanelAppLike | null } = {}) {
  const [controller] = useState(() => new OutgoingPanelController());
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
    <OutgoingLinksList
      links={snapshot.links}
      loading={snapshot.loading}
      loadError={snapshot.loadError}
      unlinkedMentions={snapshot.unlinkedMentions}
      unlinkedExpanded={snapshot.unlinkedExpanded}
      onToggleUnlinked={controller.toggleUnlinked}
      onOpenLink={controller.handleOpenLink}
      onOpenMatch={controller.handleOpenMatch}
      onLinkMatch={controller.handleLinkMatch}
      targetPath={snapshot.targetPath}
    />
  );
}
