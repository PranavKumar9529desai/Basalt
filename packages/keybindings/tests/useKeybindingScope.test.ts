import { act, cleanup, renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { keybindingService, scopeManager } from "../src";
import { KeybindingListener, KeybindingProvider } from "../src/react";
import { useKeybindingScope } from "../src/useKeybindingScope";

// createElement rather than JSX: this package's vitest config carries no JSX
// transform, and the wrapper is the only JSX-shaped thing here.
function wrapper({ children }: { children: ReactNode }) {
  return createElement(
    KeybindingProvider,
    null,
    createElement(KeybindingListener),
    children,
  );
}

function pressEscape() {
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("useKeybindingScope", () => {
  it("runs the scoped handler for its hotkey", () => {
    const onEscape = vi.fn();
    renderHook(() => useKeybindingScope({ Escape: onEscape }), { wrapper });

    pressEscape();

    expect(onEscape).toHaveBeenCalledTimes(1);
  });

  it("keeps running the newest handler without re-registering the scope", () => {
    const first = vi.fn();
    const second = vi.fn();

    const { rerender } = renderHook(
      ({ handler }: { handler: () => void }) =>
        useKeybindingScope({ Escape: handler }),
      { wrapper, initialProps: { handler: first } },
    );

    rerender({ handler: second });
    pressEscape();

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("does not register while enabled is false", () => {
    const onEscape = vi.fn();
    renderHook(
      () => useKeybindingScope({ Escape: onEscape }, { enabled: false }),
      { wrapper },
    );

    pressEscape();

    expect(onEscape).not.toHaveBeenCalled();
  });

  it("stops handling after unmount", () => {
    const onEscape = vi.fn();
    const { unmount } = renderHook(
      () => useKeybindingScope({ Escape: onEscape }),
      { wrapper },
    );

    unmount();
    pressEscape();

    expect(onEscape).not.toHaveBeenCalled();
  });

  it("isolate blocks the background scope from receiving the key", () => {
    const background = vi.fn();
    const top = vi.fn();

    const backgroundScope = keybindingService.pushScope(undefined, "background");
    backgroundScope.register("Escape", background);

    try {
      renderHook(
        () =>
          useKeybindingScope({ Escape: top }, { isolate: true, name: "modal" }),
        { wrapper },
      );

      pressEscape();

      expect(top).toHaveBeenCalledTimes(1);
      expect(background).not.toHaveBeenCalled();
    } finally {
      cleanup();
      keybindingService.popScope(backgroundScope);
      expect(scopeManager.currentScope().name).toBe("root");
    }
  });
});
