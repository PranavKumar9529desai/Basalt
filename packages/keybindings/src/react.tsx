/**
 * KeybindingProvider + KeybindingListener — React integration for a
 * host-owned `KeybindingService`.
 */
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  type ReactNode,
} from "react";
import type { KeybindingService } from "./keybinding-service";

const KeybindingContext = createContext<KeybindingService | null>(null);

export function KeybindingProvider({
  children,
  service,
}: {
  children: ReactNode;
  service: KeybindingService;
}) {
  return createElement(KeybindingContext.Provider, { value: service }, children);
}

export function useKeybindingService(): KeybindingService {
  const service = useContext(KeybindingContext);
  if (!service) {
    throw new Error(
      "useKeybindingService requires a mounted <KeybindingProvider service={...}>.",
    );
  }
  return service;
}

/**
 * Mounts a single window keydown listener that routes through KeybindingService.
 * Mount this once at the app root.
 */
export function KeybindingListener() {
  const service = useKeybindingService();

  const handleKeydown = useCallback(
    (e: KeyboardEvent) => {
      service.handleKeydown(e);
    },
    [service],
  );
  useEffect(() => {
    window.addEventListener("keydown", handleKeydown, { capture: true });
    return () => {
      window.removeEventListener("keydown", handleKeydown, { capture: true });
    };
  }, [handleKeydown]);

  return null;
}
