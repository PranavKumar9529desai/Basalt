import { useEffect, useRef } from "react";
import type { ViewProps } from "@workspace/views";
import { useViewServices } from "@workspace/views/react";
import { useLightboxStore } from "../../features/editor";
import {
  mountAssetView,
  type AssetLightboxItem,
  type AssetViewHandle,
} from "./AssetView.native";

/**
 * Thin React host bridge around the native imperative asset pane viewer.
 * Resolves view services and the lightbox store through legacy hooks until
 * shared registration wiring switches `"asset"` to `createAssetViewBasaltView`.
 */
export function AssetView({ tab }: ViewProps) {
  const services = useViewServices();
  const openInSystem = services.openInSystem;
  const openLightbox = useLightboxStore((s) => s.openLightbox);
  const hostRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<AssetViewHandle | null>(null);
  const callbacksRef = useRef({
    resolveAsset: services.resolveAsset,
    openInSystem,
    openLightbox,
  });
  callbacksRef.current = {
    resolveAsset: services.resolveAsset,
    openInSystem,
    openLightbox,
  };
  const hasResolveAsset = Boolean(services.resolveAsset);
  const hasOpenInSystem = Boolean(openInSystem);
  const hasOpenLightbox = Boolean(openLightbox);
  const path = tab.path;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handle = mountAssetView(host, {
      path,
      resolveAssetUrl: callbacksRef.current.resolveAsset
        ? (target) => callbacksRef.current.resolveAsset?.(target) ?? null
        : undefined,
      openInSystem: callbacksRef.current.openInSystem
        ? (target) => callbacksRef.current.openInSystem?.(target)
        : undefined,
      openLightbox: callbacksRef.current.openLightbox
        ? (items: readonly AssetLightboxItem[], index: number) =>
            callbacksRef.current.openLightbox?.([...items], index)
        : undefined,
    });
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, [path, hasResolveAsset, hasOpenInSystem, hasOpenLightbox]);

  return <div ref={hostRef} className="h-full w-full" />;
}
