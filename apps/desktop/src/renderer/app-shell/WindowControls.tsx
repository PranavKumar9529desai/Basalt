import { useLayoutEffect, useRef } from "react";
import {
  isLinuxPlatform,
  isMacPlatform,
  isWindowsPlatform,
  mountAppWindowControls,
  type AppWindowControlsHandle,
} from "./windowControlsController";

export { isLinuxPlatform, isMacPlatform, isWindowsPlatform };

/**
 * Thin React adapter over the native `mountAppWindowControls` controller for
 * remaining legacy/test React surfaces.
 */
export function WindowControls({ className }: { className?: string } = {}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<AppWindowControlsHandle | null>(null);

  const classNameRef = useRef(className);
  classNameRef.current = className;

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handle = mountAppWindowControls({ className: classNameRef.current });
    handleRef.current = handle;
    if (handle.element) host.appendChild(handle.element);
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    handleRef.current?.update({ className });
  }, [className]);

  if (!isWindowsPlatform() && !isLinuxPlatform()) return null;

  return <div ref={hostRef} style={{ display: "contents" }} />;
}
