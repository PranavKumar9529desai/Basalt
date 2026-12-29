import { createClipboard, type EndpointTables } from "@workspace/platform";
import { DisposableStore } from "@workspace/utils";
import { pathWithoutExt } from "@workspace/utils/pure";
import { CANVAS_CARD_MENU_MIME } from "./chrome/chromeHost";
import type { CanvasCamera } from "./engine/camera";
import {
  CANVAS_CLIPBOARD_MIME,
  cloneClipboardPayload,
  layoutMultiFileNodes,
  parseExternalPasteText,
  serializeSelectionForClipboard,
  type CanvasClipboardPayload,
} from "./engine/canvasClipboard";
import type { Point } from "./engine/geometry";
import type { CanvasSceneStore } from "./engine/sceneStore";
import { getCanvasFeatureState } from "./lib/canvasFeatureState";
import { registerCanvasFileDrop } from "./lib/canvasDrop";
import { fileSizeForPath } from "./lib/nodeKinds";
import type { CanvasNode } from "./types";
import type { CanvasActions } from "./viewActions";
import { clientToWorld } from "./viewActions";

const CANVAS_CLIPBOARD_TEXT_KEY = `${CANVAS_CLIPBOARD_MIME}:text`;

export interface CanvasTransferDeps {
  readonly wrapperEl: HTMLElement;
  readonly store: CanvasSceneStore;
  readonly camera: CanvasCamera;
  readonly selection: Set<string>;
  readonly leafId: string;
  readonly createId: (prefix: string) => string;
  readonly endpoints: EndpointTables | undefined;
  readonly actions: CanvasActions;
  readonly isReadOnly: () => boolean;
  readonly selectionChanged: () => void;
  readonly requestRender: () => void;
}

export interface CanvasTransfer {
  copy(): void;
  paste(): Promise<void>;
  destroy(): void;
}

function clipboardText(nodes: readonly CanvasNode[]): string {
  return nodes
    .map((node) => {
      if (node.type === "text") return node.text;
      if (node.type === "link") return node.url;
      if (node.type === "file") return `[[${pathWithoutExt(node.file)}]]`;
      return "";
    })
    .filter((line) => line.length > 0)
    .join("\n");
}

function dropOrigin(
  world: Point,
  files: readonly string[],
): Point {
  if (files.length === 0) return { x: Math.round(world.x), y: Math.round(world.y) };
  const size = fileSizeForPath(files[0]!);
  return {
    x: Math.round(world.x - size.width / 2),
    y: Math.round(world.y - size.height / 2),
  };
}

export function createCanvasTransfer(deps: CanvasTransferDeps): CanvasTransfer {
  const { wrapperEl, store, camera, selection, endpoints, actions } = deps;
  const typedStore = () => getCanvasFeatureState()?.clipboardTyped ?? null;

  const copy = (): void => {
    if (deps.isReadOnly()) return;
    const payload = serializeSelectionForClipboard(store, selection);
    if (!payload) return;
    const text = clipboardText(payload.nodes);
    const typed = typedStore();
    if (typed) {
      typed.set(CANVAS_CLIPBOARD_MIME, payload);
      typed.set(CANVAS_CLIPBOARD_TEXT_KEY, text);
    }
    if (!endpoints) return;
    void createClipboard(endpoints)
      .writeText(text)
      .catch(() => undefined);
  };

  const paste = async (): Promise<void> => {
    if (deps.isReadOnly()) return;
    const typed = typedStore();
    const payload = typed?.get(CANVAS_CLIPBOARD_MIME) as
      | CanvasClipboardPayload
      | undefined;
    const copiedText = typed?.get(CANVAS_CLIPBOARD_TEXT_KEY);
    let systemText: string | null = null;
    if (endpoints) {
      try {
        systemText = await createClipboard(endpoints).readText();
      } catch {
        systemText = null;
      }
    }
    const inMemory =
      payload && Array.isArray(payload.nodes) && payload.nodes.length > 0
        ? payload
        : null;
    const matchesCopied =
      typeof copiedText === "string" && systemText === copiedText;
    if (inMemory && (systemText === null || matchesCopied)) {
      const center = { x: camera.x, y: camera.y };
      const cloned = cloneClipboardPayload(
        inMemory,
        center,
        () => deps.createId("node"),
      );
      store.batch(() => {
        for (const node of cloned.nodes) store.addNode(node);
        for (const edge of cloned.edges) store.addEdge(edge);
      });
      selection.clear();
      for (const node of cloned.nodes) selection.add(node.id);
      deps.selectionChanged();
      deps.requestRender();
      return;
    }
    if (!systemText) return;
    const node = parseExternalPasteText(
      systemText,
      { x: camera.x, y: camera.y },
      () => deps.createId("node"),
    );
    if (!node) return;
    store.addNode(node);
    selection.clear();
    selection.add(node.id);
    deps.selectionChanged();
    deps.requestRender();
  };

  const addDroppedPaths = (paths: readonly string[], world: Point): void => {
    if (paths.length === 0 || deps.isReadOnly()) return;
    const origin = dropOrigin(world, paths);
    const nodes = layoutMultiFileNodes(
      paths.map((file) => {
        const size = fileSizeForPath(file);
        return { file, width: size.width, height: size.height };
      }),
      origin,
      () => deps.createId("node"),
    );
    store.batch(() => {
      for (const node of nodes) store.addNode(node);
    });
    deps.requestRender();
  };

  const onDragOver = (event: DragEvent): void => {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  };

  const onDrop = (event: DragEvent): void => {
    event.preventDefault();
    if (deps.isReadOnly()) return;
    const dataTransfer = event.dataTransfer;
    const world = clientToWorld(
      wrapperEl,
      camera,
      event.clientX,
      event.clientY,
    );
    const cardKind = dataTransfer?.getData?.(CANVAS_CARD_MENU_MIME) ?? "";
    if (cardKind) {
      if (cardKind === "text") actions.addTextCard(world);
      else if (cardKind === "note") actions.addNote(world);
      else if (cardKind === "media") actions.addMedia(world);
      return;
    }
    const files = Array.from(dataTransfer?.files ?? []);
    const paths = files
      .map((file) => (file as File & { path?: string }).path || file.name)
      .filter(Boolean);
    if (paths.length > 0) {
      addDroppedPaths(paths, world);
      return;
    }
    const text = dataTransfer?.getData?.("text/plain")?.trim() ?? "";
    if (!text) return;
    const node = parseExternalPasteText(
      text,
      world,
      () => deps.createId("node"),
    );
    if (!node) return;
    store.addNode(node);
    deps.requestRender();
  };

  const listeners = new DisposableStore();
  listeners.addEventListener(wrapperEl, "dragover", onDragOver);
  listeners.addEventListener(wrapperEl, "drop", onDrop);
  const unregisterFileDrop = registerCanvasFileDrop(
    deps.leafId,
    wrapperEl,
    ({ x, y, filePath }: { x: number; y: number; filePath: string }) => {
      if (deps.isReadOnly()) return;
      const world = clientToWorld(wrapperEl, camera, x, y);
      addDroppedPaths([filePath], world);
    },
  );

  return {
    copy,
    paste,
    destroy() {
      listeners.dispose();
      unregisterFileDrop();
    },
  };
}
