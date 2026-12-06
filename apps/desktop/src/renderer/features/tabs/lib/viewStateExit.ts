import type { IDisposable } from "@workspace/utils";
import type { LeafViewState } from "../types";

export type FileViewStateExitListener = (
  path: string,
  viewState: LeafViewState,
) => void;

let listener: FileViewStateExitListener | null = null;

export function registerFileViewStateExitListener(
  fn: FileViewStateExitListener,
): IDisposable {
  listener = fn;
  return {
    dispose: () => {
      if (listener === fn) listener = null;
    },
  };
}

export function emitOutgoingFileViewState(
  path: string | undefined,
  viewState: unknown,
): void {
  if (!listener || !path || !viewState || typeof viewState !== "object") return;
  if (path.startsWith("view://") || path.startsWith("folder://")) return;
  listener(path, viewState as LeafViewState);
}
