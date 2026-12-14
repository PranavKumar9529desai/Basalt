import { beforeEach, describe, expect, it, vi } from "vitest";

const { promptResultMock } = vi.hoisted(() => ({
  promptResultMock: vi.fn(),
}));

vi.mock("./lib/api", () => ({
  pluginPromptResult: (...args: unknown[]) => promptResultMock(...args),
}));

import { usePluginsStore } from "./store";

describe("usePluginsStore ephemeral UI state", () => {
  beforeEach(() => {
    promptResultMock.mockReset();
    promptResultMock.mockResolvedValue(undefined);
    usePluginsStore.getState().reset();
  });

  it("adds and removes notices", () => {
    const store = usePluginsStore.getState();
    store.addNotice("First", null);
    store.addNotice("Second", null);
    const notices = usePluginsStore.getState().notices;
    expect(notices.map((n) => n.message)).toEqual(["First", "Second"]);

    usePluginsStore.getState().removeNotice(notices[0]!.id);
    expect(
      usePluginsStore.getState().notices.map((n) => n.message),
    ).toEqual(["Second"]);
  });

  it("opens and closes modals", () => {
    const store = usePluginsStore.getState();
    store.openModal({ title: "Demo", body: "Hi" } as never);
    expect(usePluginsStore.getState().activeModal).toEqual({
      title: "Demo",
      body: "Hi",
    });
    store.closeModal();
    expect(usePluginsStore.getState().activeModal).toBeNull();
  });

  it("opens and resolves prompts", async () => {
    const store = usePluginsStore.getState();
    store.openPrompt({ promptId: 7, message: "Name?" } as never);
    expect(usePluginsStore.getState().pendingPrompt).toEqual({
      promptId: 7,
      message: "Name?",
    });
    await store.resolvePrompt(7, "Basalt");
    expect(usePluginsStore.getState().pendingPrompt).toBeNull();
    expect(promptResultMock).toHaveBeenCalledWith(7, "Basalt");
  });

  it("clears all ephemeral UI state on reset()", () => {
    const store = usePluginsStore.getState();
    store.addNotice("Pending", null);
    store.openModal({ title: "M", body: "B" } as never);
    store.openPrompt({ promptId: 1, message: "P" } as never);

    store.reset();
    const next = usePluginsStore.getState();
    expect(next.notices).toEqual([]);
    expect(next.activeModal).toBeNull();
    expect(next.pendingPrompt).toBeNull();
  });
});
