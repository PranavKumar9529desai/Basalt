import { useLayoutEffect, useRef } from "react";

import {
  mountThemeCarousel,
  type ThemeCarouselHandle,
} from "./ThemeCarousel.native";
import type { ThemeMeta } from "@workspace/theme/manifest";

export interface ThemeCarouselProps {
  themes: ThemeMeta[];
  activeIndex: number;
  onSelectIndex: (index: number) => void;
  onConfirm?: (theme: ThemeMeta, origin?: { x: number; y: number }) => void;
  className?: string;
}

/**
 * Thin compatibility adapter over `mountThemeCarousel` for remaining legacy
 * React surfaces (wrapper cleanup deferred to #647).
 */
export function ThemeCarousel(props: ThemeCarouselProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<ThemeCarouselHandle | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handle = mountThemeCarousel(host, {
      themes: propsRef.current.themes,
      activeIndex: propsRef.current.activeIndex,
      className: propsRef.current.className,
      onSelectIndex: (index) => propsRef.current.onSelectIndex(index),
      onConfirm: (theme, origin) => propsRef.current.onConfirm?.(theme, origin),
    });
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    handleRef.current?.update({
      themes: props.themes,
      activeIndex: props.activeIndex,
      className: props.className,
      onSelectIndex: (index) => propsRef.current.onSelectIndex(index),
      onConfirm: (theme, origin) => propsRef.current.onConfirm?.(theme, origin),
    });
  });

  return <div ref={hostRef} style={{ display: "contents" }} />;
}
