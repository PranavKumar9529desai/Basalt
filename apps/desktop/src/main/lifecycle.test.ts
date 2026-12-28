import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BrowserWindow } from "electron";

const mocks = vi.hoisted(() => ({
  quit: vi.fn(),
}));

vi.mock("electron", () => ({
  app: { on: vi.fn(), quit: mocks.quit },
  BrowserWindow: class {},
}));

import {
  handleFlushAndClose,
  requestFlushBeforeInstall,
  resetWindowLifecycleState,
  wireWindowLifecycle,
} from "./lifecycle";

type CloseListener = (event: { preventDefault: () => void }) => void;

function createFakeWindow() {
  let closeListener: CloseListener | null = null;
  const state = {
    messages: [] as string[],
    closed: false,
    destroyed: false,
    prevented: false,
  };
  const raw = {
    webContents: {
      send: (channel: string) => {
        state.messages.push(channel);
      },
      isCrashed: () => false,
    },
    isDestroyed: () => state.destroyed,
    on: (event: string, listener: CloseListener) => {
      if (event === "close") closeListener = listener;
    },
    close: () => {
      state.closed = true;
    },
    destroy: () => {
      state.destroyed = true;
    },
  };
  return {
    win: raw as unknown as BrowserWindow,
    state,
    triggerClose() {
      const event = {
        preventDefault: () => {
          state.prevented = true;
        },
      };
      closeListener?.(event);
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  resetWindowLifecycleState();
  vi.clearAllMocks();
});

afterEach(() => {
  resetWindowLifecycleState();
  vi.useRealTimers();
});

describe("requestFlushBeforeInstall lifecycle", () => {
  it("ignores a late flush_and_close after the install flush timed out", async () => {
    const { win, state } = createFakeWindow();
    const pending = requestFlushBeforeInstall(win);
    expect(state.messages).toEqual(["app://request-close"]);

    await vi.advanceTimersByTimeAsync(1500);
    await expect(pending).resolves.toBe(false);

    handleFlushAndClose(win);
    expect(state.closed).toBe(false);
    expect(state.destroyed).toBe(false);
    expect(win.isDestroyed()).toBe(false);

    // The aborted sequence no longer blocks a later legitimate install flush.
    const retry = requestFlushBeforeInstall(win);
    expect(state.messages).toHaveLength(2);
    handleFlushAndClose(win);
    await expect(retry).resolves.toBe(true);
    expect(state.closed).toBe(false);
    expect(state.destroyed).toBe(false);
  });

  it("aborts cleanly instead of hijacking an in-flight window close", async () => {
    const { win, state, triggerClose } = createFakeWindow();
    wireWindowLifecycle(win);

    triggerClose();
    expect(state.prevented).toBe(true);
    expect(state.messages).toHaveLength(1);

    await expect(requestFlushBeforeInstall(win)).resolves.toBe(false);
    expect(state.messages).toHaveLength(1);
  });

  it("rejects a concurrent install flush while one is already waiting", async () => {
    const { win, state } = createFakeWindow();
    const first = requestFlushBeforeInstall(win);

    await expect(requestFlushBeforeInstall(win)).resolves.toBe(false);
    expect(state.messages).toHaveLength(1);

    handleFlushAndClose(win);
    await expect(first).resolves.toBe(true);
    expect(state.closed).toBe(false);
    expect(state.destroyed).toBe(false);
  });
});
