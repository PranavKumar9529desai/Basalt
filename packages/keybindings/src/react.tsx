/**
 * KeybindingProvider + KeybindingListener — React integration for KeybindingService.
 * Architecture: KeybindingProvider makes the service injectable via
 * Context (DI without a container); it defaults to the process-wide
 * singleton, and a test/host page may pass its own instance via the
 * `service` prop. KeybindingListener mounts a single window keydown
 * listener that routes through the service. Features use
 * useKeybindingService() to call setContext() — they never import
 * the service directly.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  type ReactNode,
} from "react";
import { KeybindingService, keybindingService } from "./keybinding-service";

const KeybindingContext = createContext<KeybindingService>(keybindingService);

export function KeybindingProvider({
  children,
  service = keybindingService,
}: {
  children: ReactNode;
  /** Injectable instance — defaults to the process-wide singleton. */
  service?: KeybindingService;
}) {
  return (
    <KeybindingContext.Provider value={service}>
      {children}
    </KeybindingContext.Provider>
  );
}

export function useKeybindingService(): KeybindingService {
  return useContext(KeybindingContext);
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

  const handleKeyup = useCallback(
    (e: KeyboardEvent) => {
      service.handleKeyup(e);
    },
    [service],
  );

  useEffect(() => {
    window.addEventListener("keydown", handleKeydown);
    // Keyup is the recovery path for CEF accelerator-swallowed keydowns
    // (e.g. Ctrl+Shift+T, a registered Chromium accelerator whose first
    // keydown never reaches the page). See KeybindingService.handleKeyup.
    window.addEventListener("keyup", handleKeyup);
    return () => {
      window.removeEventListener("keydown", handleKeydown);
      window.removeEventListener("keyup", handleKeyup);
    };
  }, [handleKeydown, handleKeyup]);

  return null;
}
