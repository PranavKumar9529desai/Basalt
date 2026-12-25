import { useEffect, useRef } from "react";
import type { TagCountsAppLike } from "../types";
import {
  mountTagColorStyles,
  type TagColorStylesHandle,
} from "./TagColorStyles.native";

export interface TagColorStylesProps {
  /** App hub slice supplied by the shell host; records pull through it. */
  app?: TagCountsAppLike | null;
}

/**
 * Thin React compatibility wrapper for the shell's single stylesheet mount
 * until shared registration wiring (#647) uses the native factory directly.
 */
export function TagColorStyles({ app }: TagColorStylesProps = {}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<TagColorStylesHandle | null>(null);
  const appRef = useRef(app);
  appRef.current = app;

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const handle = mountTagColorStyles(el, appRef.current);
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, []);

  useEffect(() => {
    handleRef.current?.update(app);
  }, [app]);

  return <div ref={hostRef} style={{ display: "contents" }} />;
}
