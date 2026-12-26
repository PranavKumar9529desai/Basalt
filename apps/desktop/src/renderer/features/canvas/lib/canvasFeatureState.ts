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
 * clipboard, active command handle, dynamic node kinds/cache). */
export interface CanvasFeatureState {
  readonly dropRegistrations: Map<string, CanvasDropRegistration>;
  readonly clipboardTyped: Map<string, unknown>;
  readonly extraNodeKinds: unknown[];
  activeCanvas: unknown;
  nodeTypesCache: unknown;
  reset(): void;
  dispose(): void;
}

export function createCanvasFeatureState(): CanvasFeatureState {
  let activeCanvas: unknown = null;
  let nodeTypesCache: unknown = null;
  const state: CanvasFeatureState = Object.freeze({
    dropRegistrations: new Map<string, CanvasDropRegistration>(),
    clipboardTyped: new Map<string, unknown>(),
    extraNodeKinds: [],
    get activeCanvas() {
      return activeCanvas;
    },
    set activeCanvas(value: unknown) {
      activeCanvas = value;
    },
    get nodeTypesCache() {
      return nodeTypesCache;
    },
    set nodeTypesCache(value: unknown) {
      nodeTypesCache = value;
    },
    reset(): void {
      state.dropRegistrations.clear();
      state.clipboardTyped.clear();
      state.extraNodeKinds.length = 0;
      activeCanvas = null;
      nodeTypesCache = null;
    },
    dispose(): void {
      state.reset();
    },
  });
  return state;
}

let activeCanvasState: CanvasFeatureState | null = createCanvasFeatureState();

/** Install the active vault runtime's canvas state; null clears it. */
export function installCanvasFeatureState(
  state: CanvasFeatureState | null,
): void {
  activeCanvasState = state;
}

export function getCanvasFeatureState(): CanvasFeatureState | null {
  return activeCanvasState;
}
