import { useEffect, useRef } from "react";
import { resolveActiveController } from "../../shared/actions/activeEditor";
import {
  mountEditorLensView,
  type EditorLensHandle,
} from "./EditorLens.native";

/**
 * Thin React host bridge around the native imperative EditorLens panel.
 * Shared registration wiring switches `"editor-lens"` to
 * `createEditorLensBasaltView` later.
 */
export function EditorLensView() {
  const hostRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<EditorLensHandle | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handle = mountEditorLensView(host, {
      activeView: () => resolveActiveController()?.getView() ?? null,
    });
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, []);

  return <div ref={hostRef} className="h-full w-full" />;
}
