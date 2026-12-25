import { useLayoutEffect, useRef, type HTMLAttributes } from "react";
import {
  mountWindowControls,
  type WindowControlsHandle,
} from "./mountWindowControls";

export interface WindowControlsProps extends HTMLAttributes<HTMLDivElement> {
  isMaximized?: boolean;
  onMinimize?: () => void;
  onMaximize?: () => void;
  onClose?: () => void;
}

/**
 * Window caption buttons (Minimize, Maximize / Restore, Close).
 *
 * Thin React adapter over the native `mountWindowControls` primitive for
 * remaining legacy/test React surfaces (ADR-0151).
 */
export function WindowControls({
  isMaximized = false,
  onMinimize,
  onMaximize,
  onClose,
  className,
  ...props
}: WindowControlsProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<WindowControlsHandle | null>(null);
  const callbacksRef = useRef({ onMinimize, onMaximize, onClose });
  callbacksRef.current = { onMinimize, onMaximize, onClose };

  const initialRef = useRef({ isMaximized, className });
  initialRef.current = { isMaximized, className };

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handle = mountWindowControls({
      isMaximized: initialRef.current.isMaximized,
      className: initialRef.current.className,
      onMinimize: () => callbacksRef.current.onMinimize?.(),
      onMaximize: () => callbacksRef.current.onMaximize?.(),
      onClose: () => callbacksRef.current.onClose?.(),
    });
    handleRef.current = handle;
    host.appendChild(handle.element);
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    handleRef.current?.update({ isMaximized, className });
  }, [isMaximized, className]);

  return (
    <div
      ref={hostRef}
      style={{ display: "contents" }}
      {...props}
    />
  );
}
