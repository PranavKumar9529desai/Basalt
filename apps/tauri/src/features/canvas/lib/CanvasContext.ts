import { createContext, useContext } from "react";

export interface CanvasContextValue {
  updateNodeData: (id: string, patch: Record<string, unknown>) => void;
  saveNow: () => void;
}

export const CanvasContext = createContext<CanvasContextValue | null>(null);

export function useCanvas(): CanvasContextValue {
  const ctx = useContext(CanvasContext);
  if (!ctx) {
    throw new Error("useCanvas must be used within CanvasContext.Provider");
  }
  return ctx;
}
