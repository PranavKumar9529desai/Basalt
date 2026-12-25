import { useLayoutEffect, useRef } from "react";
import { useKeybindingService } from "@workspace/keybindings/react";
import { useEditorStatusStore } from "../features/editor";
import {
  EDITOR_FONT_SIZE_BOUNDS,
  useSettingsStore,
  ZOOM_BOUNDS,
} from "../features/settings";
import type { App } from "../shared/app";
import { getActiveNote } from "../shared/hooks/useActiveNote";
import { mountStatusBar, type StatusBarHandle } from "./statusBarController";

export interface StatusBarProps {
  /** Live app hub, injected by the workspace host that mounts the bar. */
  app?: App;
}

/**
 * Thin React adapter over the native `mountStatusBar` controller for
 * remaining legacy/test React surfaces.
 */
export function StatusBar({ app }: StatusBarProps = {}) {
  const commands = useKeybindingService().getCommandService();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<StatusBarHandle | null>(null);

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const handle = mountStatusBar({
      app,
      commands,
      readStats: () => {
        const state = useEditorStatusStore.getState();
        return state.selectionStats ?? state.docStats;
      },
      subscribeStats: (listener) => useEditorStatusStore.subscribe(listener),
      readActiveNote: () => getActiveNote(),
      readZoomLevel: () => {
        const val = useSettingsStore.getState().values.zoomLevel;
        return typeof val === "number" ? val : ZOOM_BOUNDS.default;
      },
      readEditorFontSize: () => {
        const val = useSettingsStore.getState().values.editorFontSize;
        return typeof val === "number" ? val : EDITOR_FONT_SIZE_BOUNDS.default;
      },
      subscribeSettings: (listener) => useSettingsStore.subscribe(listener),
      defaultZoomLevel: ZOOM_BOUNDS.default,
      defaultEditorFontSize: EDITOR_FONT_SIZE_BOUNDS.default,
    });
    handleRef.current = handle;
    host.appendChild(handle.element);
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
  }, [app, commands]);

  return <div ref={hostRef} style={{ display: "contents" }} />;
}
