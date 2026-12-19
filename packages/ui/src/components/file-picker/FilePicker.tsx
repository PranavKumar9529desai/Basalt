import { useLayoutEffect, useRef } from "react";
import type { FilePickerProps } from "./types";
import { FilePickerSurface } from "./FilePickerSurface";

/**
 * Thin host for non-prompt React callers (canvas pickers and tests). All
 * prompt interaction, rows and chrome are owned by FilePickerSurface.
 */
export function FilePicker(props: FilePickerProps) {
  const surfaceRef = useRef<FilePickerSurface | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  useLayoutEffect(() => {
    const surface = new FilePickerSurface(propsRef.current);
    surfaceRef.current = surface;
    return () => {
      surface.destroy();
      surfaceRef.current = null;
    };
  }, []);
  useLayoutEffect(() => {
    surfaceRef.current?.update(props);
  });
  return null;
}
