import { basename, classifyMediaExtension, extensionOf } from "@workspace/ui";
import { AssetViewer } from "@workspace/ui/components/asset-viewer";
import type { ViewProps } from "@workspace/views";
import { useViewServices } from "@workspace/views";

/**
 * Asset pane leaf: resolves the tab's file to a URL and hands it to the
 * presentational AssetViewer. Non-media files never reach this view (the
 * registry routes them to the OS), so the fallback only covers unresolved URLs.
 */
export function AssetView({ tab }: ViewProps) {
  const services = useViewServices();
  const kind = classifyMediaExtension(extensionOf(tab.path));
  const url = services.resolveAsset?.(tab.path) ?? null;
  if (!url || kind === "other" || kind === "pdf") {
    return (
      <div className="flex h-full items-center justify-center p-8 text-xs text-[var(--text-muted,var(--sat-text-muted))]">
        This file has no in-app preview.
      </div>
    );
  }
  return <AssetViewer url={url} kind={kind} name={basename(tab.path)} />;
}
