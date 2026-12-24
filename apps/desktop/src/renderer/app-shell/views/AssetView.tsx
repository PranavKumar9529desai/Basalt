import { basename, classifyMediaExtension, extensionOf } from "@workspace/ui";
import { AssetViewer } from "@workspace/ui/components/asset-viewer";
import type { ViewProps } from "@workspace/views";
import { useViewServices } from "@workspace/views/react";
import { useLightboxStore } from "../../features/editor";
import { HtmlWidgetView } from "./HtmlWidgetView";

/**
 * Asset pane leaf: resolves the tab's file to a URL and hands it to the
 * presentational AssetViewer, which owns the unsupported/failed presentation.
 *
 * The registry only routes `in-app` extensions, so an unsupported file reaches
 * this leaf only through a stale restored tab — the viewer still shows the OS
 * handoff instead of an empty pane.
 *
 * `.html` is the one asset that never becomes an `asset://` URL: it is mounted
 * only as a host-minted `widget://` frame inside {@link HtmlWidgetView}.
 */
export function AssetView({ tab }: ViewProps) {
  const services = useViewServices();
  const openInSystem = services.openInSystem;
  const openLightbox = useLightboxStore((s) => s.openLightbox);

  if (extensionOf(tab.path) === "html") {
    return (
      <HtmlWidgetView
        key={tab.path}
        path={tab.path}
        onOpenSystem={openInSystem ? () => openInSystem(tab.path) : undefined}
      />
    );
  }

  const url = services.resolveAsset?.(tab.path) ?? null;

  const handleOpenLightbox = () => {
    if (url) {
      openLightbox(
        [{ url, target: tab.path, title: basename(tab.path) }],
        0,
      );
    }
  };
  return (
    <AssetViewer
      url={url}
      kind={classifyMediaExtension(extensionOf(tab.path))}
      name={basename(tab.path)}
      onOpenSystem={openInSystem ? () => openInSystem(tab.path) : undefined}
      onOpenLightbox={handleOpenLightbox}
    />
  );
}
