import { afterEach, describe, expect, it, vi } from "vitest";
import {
  bindPluginHostClient,
  getPluginViewSnapshot,
  type PluginHostClientLike,
} from "./pluginClientRef";
import { emptyPluginRegistry } from "./registry";

function fakeClient(): PluginHostClientLike & {
  setLoading: (value: boolean) => void;
  setError: (value: string | null) => void;
  emit: () => void;
} {
  let isLoading = false;
  let error: string | null = null;
  const listeners = new Set<() => void>();
  const client = {
    registry: emptyPluginRegistry(),
    plugins: [] as never[],
    get isLoading() {
      return isLoading;
    },
    get error() {
      return error;
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    loadPlugins: vi.fn(async () => []),
    setEnabled: vi.fn(async () => []),
    setLoading: (value: boolean) => {
      isLoading = value;
    },
    setError: (value: string | null) => {
      error = value;
    },
    emit: () => {
      for (const listener of listeners) listener();
    },
  };
  return client as never;
}

describe("getPluginViewSnapshot", () => {
  afterEach(() => {
    bindPluginHostClient(null)();
  });

  it("is stable when nothing changed and changes on loading/error transitions", () => {
    const client = fakeClient();
    bindPluginHostClient(client);

    const first = getPluginViewSnapshot();
    expect(getPluginViewSnapshot()).toBe(first);
    expect(first.isLoading).toBe(false);
    expect(first.error).toBeNull();

    client.setLoading(true);
    const loading = getPluginViewSnapshot();
    expect(loading).not.toBe(first);
    expect(loading.isLoading).toBe(true);
    expect(getPluginViewSnapshot()).toBe(loading);

    client.setLoading(false);
    client.setError("Failed to load plugins.");
    const errored = getPluginViewSnapshot();
    expect(errored).not.toBe(loading);
    expect(errored.error).toBe("Failed to load plugins.");
  });

  it("returns a stable empty view when no client is bound", () => {
    const first = getPluginViewSnapshot();
    expect(first.plugins).toEqual([]);
    expect(getPluginViewSnapshot()).toBe(first);
  });
});
