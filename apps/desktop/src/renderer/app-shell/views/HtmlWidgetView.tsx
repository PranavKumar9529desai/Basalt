import { useEffect, useRef } from "react";
import {
  mountHtmlWidgetView,
  type HtmlWidgetHandle,
} from "./htmlWidgetView";

export interface HtmlWidgetViewProps {
  /** Vault-relative path of the `.html` asset. */
  path: string;
  onOpenSystem?: () => void;
}

/**
 * Thin compatibility wrapper mounting the native `htmlWidgetView` controller
 * inside legacy `AssetView` until Stage 4 converts `AssetView` to `BasaltView`.
 */
export function HtmlWidgetView({ path, onOpenSystem }: HtmlWidgetViewProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<HtmlWidgetHandle | null>(null);
  const onOpenSystemRef = useRef(onOpenSystem);
  onOpenSystemRef.current = onOpenSystem;

  const hasOpenSystem = Boolean(onOpenSystem);
  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const handle = mountHtmlWidgetView(el, {
      path,
      onOpenSystem: hasOpenSystem ? () => onOpenSystemRef.current?.() : undefined,
    });
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, [path, hasOpenSystem]);

  return <div ref={hostRef} className="h-full w-full" />;
}
