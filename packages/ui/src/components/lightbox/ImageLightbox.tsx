import { useLayoutEffect, useRef } from "react";

import {
  mountImageLightbox,
  type ImageLightboxHandle,
} from "./ImageLightbox.native";
import type { ImageLightboxProps } from "./types";

/**
 * Thin compatibility adapter over `mountImageLightbox` for the unowned
 * Overlays lazy import (wrapper cleanup deferred to #647).
 */
export function ImageLightbox(props: ImageLightboxProps) {
  const propsRef = useRef(props);
  propsRef.current = props;
  const handleRef = useRef<ImageLightboxHandle | null>(null);

  useLayoutEffect(() => {
    const handle = mountImageLightbox({
      ...propsRef.current,
      onIndexChange: (index) => propsRef.current.onIndexChange(index),
      onClose: () => propsRef.current.onClose(),
      onOpenSystem: propsRef.current.onOpenSystem
        ? (target) => propsRef.current.onOpenSystem?.(target)
        : undefined,
      onCopyImage: propsRef.current.onCopyImage
        ? (item) => propsRef.current.onCopyImage?.(item)
        : undefined,
    });
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    handleRef.current?.update({
      ...props,
      onIndexChange: (index) => propsRef.current.onIndexChange(index),
      onClose: () => propsRef.current.onClose(),
      onOpenSystem: props.onOpenSystem
        ? (target) => propsRef.current.onOpenSystem?.(target)
        : undefined,
      onCopyImage: props.onCopyImage
        ? (item) => propsRef.current.onCopyImage?.(item)
        : undefined,
    });
  });

  return null;
}
