import { useLayoutEffect, useRef } from "react";

import {
  mountThemePreviewCard,
  type ThemePreviewCardHandle,
} from "./ThemePreviewCard.native";
import type { ThemeMeta } from "@workspace/theme/manifest";

export interface ThemePreviewCardProps {
  theme: ThemeMeta;
  isSelected?: boolean;
  onClick?: (e: React.MouseEvent<HTMLElement>) => void;
  className?: string;
  width?: number;
}

/**
 * Thin compatibility adapter over `mountThemePreviewCard` for remaining legacy
 * React surfaces (wrapper cleanup deferred to #647).
 */
export function ThemePreviewCard(props: ThemePreviewCardProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<ThemePreviewCardHandle | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handle = mountThemePreviewCard(host, {
      theme: propsRef.current.theme,
      isSelected: propsRef.current.isSelected,
      className: propsRef.current.className,
      width: propsRef.current.width,
      onClick: (event) => propsRef.current.onClick?.(event as never),
    });
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    handleRef.current?.update({
      theme: props.theme,
      isSelected: props.isSelected,
      className: props.className,
      width: props.width,
      onClick: (event) => propsRef.current.onClick?.(event as never),
    });
  });

  return <div ref={hostRef} />;
}
