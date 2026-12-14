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

  it("deduplicates identical notices", () => {
    const store = usePluginsStore.getState();
    store.addNotice("Same", null);
    store.addNotice("Same", null);
    expect(usePluginsStore.getState().notices).toHaveLength(1);
  });

  it("opens and resolves prompts", async () => {
    const store = usePluginsStore.getState();
    store.openPrompt({ id: 7, title: "Name?" });
    expect(usePluginsStore.getState().pendingPrompt).toEqual({
      id: 7,
      title: "Name?",
    });
    await store.resolvePrompt(7, "Basalt");
    expect(usePluginsStore.getState().pendingPrompt).toBeNull();
    expect(promptResultMock).toHaveBeenCalledWith(7, "Basalt");
  });

  it("does not clear a newer prompt when resolving an older one", async () => {
    const store = usePluginsStore.getState();
    store.openPrompt({ id: 7, title: "Old" });
    store.openPrompt({ id: 8, title: "New" });
    await store.resolvePrompt(7, "Basalt");
    expect(usePluginsStore.getState().pendingPrompt).toEqual({
      id: 8,
      title: "New",
    });
    expect(promptResultMock).toHaveBeenCalledWith(7, "Basalt");
  });

  it("clears all ephemeral UI state on reset()", () => {
    const store = usePluginsStore.getState();
    store.addNotice("Pending", null);
    store.openModal({ title: "M", body: "B" } as never);
    store.openPrompt({ id: 1, title: "P" });

    store.reset();
    const next = usePluginsStore.getState();
    expect(next.notices).toEqual([]);
    expect(next.activeModal).toBeNull();
    expect(next.pendingPrompt).toBeNull();
  });
});
