import { basename, classifyMediaExtension, extensionOf } from "@workspace/ui";
import { AssetViewer } from "@workspace/ui/components/asset-viewer";
import type { ViewProps } from "@workspace/views";
import { useViewServices } from "@workspace/views";
import { useLightboxStore } from "../../features/editor";

/**
 * Asset pane leaf: resolves the tab's file to a URL and hands it to the
 * presentational AssetViewer, which owns the unsupported/failed presentation.
 *
 * The registry only routes `in-app` extensions, so an unsupported file reaches
 * this leaf only through a stale restored tab — the viewer still shows the OS
 * handoff instead of an empty pane.
 */
export function AssetView({ tab }: ViewProps) {
  const services = useViewServices();
  const url = services.resolveAsset?.(tab.path) ?? null;
  const openInSystem = services.openInSystem;
  const openLightbox = useLightboxStore((s) => s.openLightbox);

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
