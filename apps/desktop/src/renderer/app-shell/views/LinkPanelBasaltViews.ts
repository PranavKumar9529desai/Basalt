import type { BasaltView, ViewMountContext } from "@workspace/app-api";
import {
  mountBacklinksView,
  mountOutgoingLinksView,
} from "../../features/vault";
import { BacklinksPanelController } from "./BacklinksView.native";
import { OutgoingPanelController } from "./OutgoingLinksView.native";
import type {
  LinkPanelAppLike,
  LinkPanelLeafLike,
} from "./BacklinksPanelCore";

/** Native `BasaltView` for the right-dock Backlinks section. */
export function createBacklinksBasaltView(): BasaltView {
  let controller: BacklinksPanelController | null = null;
  let view: ReturnType<typeof mountBacklinksView> | null = null;
  let unsubscribe: (() => void) | null = null;

  const props = (controller: BacklinksPanelController) => {
    const snapshot = controller.getSnapshot();
    return {
      backlinks: snapshot.backlinks,
      loading: snapshot.loading,
      loadError: snapshot.loadError,
      unlinkedMentions: snapshot.unlinkedMentions,
      unlinkedExpanded: snapshot.unlinkedExpanded,
      onToggleUnlinked: controller.toggleUnlinked,
      onOpenNote: controller.handleOpenNote,
      onLinkMention: controller.handleLinkMention,
    };
  };

  return {
    type: "backlinks",
    mount(containerEl: HTMLElement, ctx: ViewMountContext): void {
      const next = new BacklinksPanelController();
      controller = next;
      next.start();
      view = mountBacklinksView(containerEl, props(next));
      unsubscribe = next.subscribe(() => {
        if (view) view.update(props(next));
      });
      next.update(
        ctx.app as unknown as LinkPanelAppLike,
        ctx.leaf as unknown as LinkPanelLeafLike,
      );
      ctx.disposables.add(() => {
        unsubscribe?.();
        unsubscribe = null;
        view?.destroy();
        view = null;
        next.dispose();
        if (controller === next) controller = null;
      });
    },
    dispose(): void {
      unsubscribe?.();
      unsubscribe = null;
      view?.destroy();
      view = null;
      controller?.dispose();
      controller = null;
    },
  };
}

/** Native `BasaltView` for the right-dock Outgoing links section. */
export function createOutgoingLinksBasaltView(): BasaltView {
  let controller: OutgoingPanelController | null = null;
  let view: ReturnType<typeof mountOutgoingLinksView> | null = null;
  let unsubscribe: (() => void) | null = null;

  const props = (controller: OutgoingPanelController) => {
    const snapshot = controller.getSnapshot();
    return {
      links: snapshot.links,
      loading: snapshot.loading,
      loadError: snapshot.loadError,
      unlinkedMentions: snapshot.unlinkedMentions,
      unlinkedExpanded: snapshot.unlinkedExpanded,
      onToggleUnlinked: controller.toggleUnlinked,
      onOpenLink: controller.handleOpenLink,
      onOpenMatch: controller.handleOpenMatch,
      onLinkMatch: controller.handleLinkMatch,
      targetPath: snapshot.targetPath,
    };
  };

  return {
    type: "outgoing-links",
    mount(containerEl: HTMLElement, ctx: ViewMountContext): void {
      const next = new OutgoingPanelController();
      controller = next;
      next.start();
      view = mountOutgoingLinksView(containerEl, props(next));
      unsubscribe = next.subscribe(() => {
        if (view) view.update(props(next));
      });
      next.update(
        ctx.app as unknown as LinkPanelAppLike,
        ctx.leaf as unknown as LinkPanelLeafLike,
      );
      ctx.disposables.add(() => {
        unsubscribe?.();
        unsubscribe = null;
        view?.destroy();
        view = null;
        next.dispose();
        if (controller === next) controller = null;
      });
    },
    dispose(): void {
      unsubscribe?.();
      unsubscribe = null;
      view?.destroy();
      view = null;
      controller?.dispose();
      controller = null;
    },
  };
}
