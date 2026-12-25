import { useKeybindingService } from "@workspace/keybindings/react";
import { type ViewProps } from "@workspace/views";
import { useViewServices } from "@workspace/views/react";
import { useEffect, useLayoutEffect, useRef } from "react";
import {
  createMarkdownLeafController,
  type MarkdownLeafController,
} from "../lib/controller/leafController";

/**
 * Temporary thin React shim over `MarkdownLeafController` until Stage 4
 * registration wiring (#647) mounts `createMarkdownEditorView` directly on
 * `ViewHost`. Zero editor state, DOM, or hot-path work lives in React.
 */
export function EditorView({ tab, leafId, leaf }: ViewProps) {
  const services = useViewServices();
  const keybindingService = useKeybindingService();
  const containerRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<MarkdownLeafController | null>(null);
  const disposeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  if (!controllerRef.current) {
    controllerRef.current = createMarkdownLeafController({
      leafId,
      initialTab: tab,
      services,
      keybindingService,
      leaf,
    });
  }

  useLayoutEffect(() => {
    const controller = controllerRef.current;
    const container = containerRef.current;
    if (!controller || !container) return;
    if (disposeTimerRef.current !== null) {
      clearTimeout(disposeTimerRef.current);
      disposeTimerRef.current = null;
    }
    controller.cancelDeferredDispose();
    controller.mountInto(container);
    return () => {
      controller.markDetached();
      disposeTimerRef.current = setTimeout(() => {
        disposeTimerRef.current = null;
        if (!controller.isMounted()) {
          controller.dispose();
          if (controllerRef.current === controller) {
            controllerRef.current = null;
          }
        }
      }, 0);
    };
  }, []);

  useEffect(() => {
    controllerRef.current?.updateTab(tab);
  }, [
    tab,
    tab.id,
    tab.path,
    tab.title,
    tab.viewMode,
    tab.line,
    tab.subpath,
    tab.docEpoch,
    tab.focusOnOpen,
    tab.renameOnOpen,
  ]);

  return (
    <div
      ref={containerRef}
      className="flex h-full min-h-0 w-full flex-col"
    />
  );
}
