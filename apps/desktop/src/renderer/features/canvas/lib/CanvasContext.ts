import { createContext, useContext } from "react";
import type { CanvasViewContextValue } from "./canvasViewContext";

export interface CanvasContextValue {
  updateNodeData: (id: string, patch: Record<string, unknown>) => void;
  saveNow: () => void;
  /** Canvas file path, when the host knows it: scopes relative links in cards. */
  path?: string;
  /** Injected vendor capability context when hosted in the escape root. */
  viewContext?: CanvasViewContextValue | null;
}

export const CanvasContext = createContext<CanvasContextValue | null>(null);

export function useCanvas(): CanvasContextValue {
  const ctx = useContext(CanvasContext);
  if (!ctx) {
    throw new Error("useCanvas must be used within CanvasContext.Provider");
  }
  return ctx;
}
