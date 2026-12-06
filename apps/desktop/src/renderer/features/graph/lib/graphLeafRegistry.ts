export interface GraphLeafHandle {
  startProgression: () => void;
  startRadialProgression: () => void;
}

const handles = new Map<string, GraphLeafHandle>();

export const graphLeafRegistry = {
  register(tabId: string, handle: GraphLeafHandle): { dispose: () => void } {
    handles.set(tabId, handle);
    return {
      dispose: () => {
        if (handles.get(tabId) === handle) {
          handles.delete(tabId);
        }
      },
    };
  },
  get(tabId: string | undefined): GraphLeafHandle | undefined {
    return tabId ? handles.get(tabId) : undefined;
  },
};
