export interface CanvasFileDropPayload {
  x: number;
  y: number;
  /** Absolute path of the dropped note/asset. */
  filePath: string;
}

export type CanvasFileDropHandler = (payload: CanvasFileDropPayload) => void;

export interface CanvasDropRegistration {
  dom: HTMLElement;
  handler: CanvasFileDropHandler;
}

/** Vault-runtime-owned canvas interaction state (drop targets, typed
 * clipboard, active command handle). */
export interface CanvasFeatureState {
  readonly dropRegistrations: Map<string, CanvasDropRegistration>;
  readonly clipboardTyped: Map<string, unknown>;
  activeCanvas: unknown;
  reset(): void;
  dispose(): void;
}

export function createCanvasFeatureState(): CanvasFeatureState {
  let activeCanvas: unknown = null;
  const state: CanvasFeatureState = Object.freeze({
    dropRegistrations: new Map<string, CanvasDropRegistration>(),
    clipboardTyped: new Map<string, unknown>(),
    get activeCanvas() {
      return activeCanvas;
    },
    set activeCanvas(value: unknown) {
      activeCanvas = value;
    },
    reset(): void {
      state.dropRegistrations.clear();
      state.clipboardTyped.clear();
      activeCanvas = null;
    },
    dispose(): void {
      state.reset();
    },
  });
  return state;
}

let activeCanvasState: CanvasFeatureState | null = null;

/** Install the active vault runtime's canvas state; null clears it. */
export function installCanvasFeatureState(
  state: CanvasFeatureState | null,
): void {
  activeCanvasState = state;
}

export function getCanvasFeatureState(): CanvasFeatureState | null {
  return activeCanvasState;
}
