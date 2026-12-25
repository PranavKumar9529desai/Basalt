import type { ViewDescriptor } from "../app/types";
import { ViewRegistry } from "../app/ViewRegistry";
import { describe, expect, it, vi } from "vitest";

import { startPluginExtensionSync } from "./pluginExtensionSync";

function pluginView(type: string, extensions: string[]): ViewDescriptor {
  return {
    type,
    name: type,
    extensions,
    dataMode: "text",
    pluginId: "com.example.plugin",
    title: type,
    navigation: true,
    component: () => null,
  };
}

const flushMicrotasks = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

describe("startPluginExtensionSync", () => {
  it("syncs the coalesced plugin extension set on register, and [] on last unregister", async () => {
    const registry = new ViewRegistry();
    const sync = vi.fn(async (_extensions: string[]) => 0);
    const handle = startPluginExtensionSync(registry, sync);

    // Synchronous burst (plugin reconcile): one coalesced sync, normalized.
    registry.register(pluginView("sketch", [".tldraw"]));
    registry.register(pluginView("diagram", [".drawio"]));
    registry.register({
      type: "markdown",
      name: "Markdown",
      extensions: [".md"],
      dataMode: "text",
      title: "Markdown",
      navigation: true,
      component: () => null,
    });
    await flushMicrotasks();
    expect(sync).toHaveBeenCalledTimes(1);
    expect(sync).toHaveBeenLastCalledWith(["drawio", "tldraw"]);

    // Unchanged set (re-register same extensions): no further sync.
    registry.unregister("sketch");
    registry.register(pluginView("sketch", [".tldraw"]));
    await flushMicrotasks();
    expect(sync).toHaveBeenCalledTimes(1);

    registry.unregister("sketch");
    await flushMicrotasks();
    expect(sync).toHaveBeenLastCalledWith(["drawio"]);

    handle.dispose();
    registry.unregister("diagram");
    await flushMicrotasks();
    expect(sync).toHaveBeenCalledTimes(2);
  });

  it("does not sync after dispose before the coalesced flush runs", async () => {
    const registry = new ViewRegistry();
    registry.register(pluginView("sketch", [".tldraw"]));
    const sync = vi.fn(async (_extensions: string[]) => 0);

    startPluginExtensionSync(registry, sync).dispose();
    await flushMicrotasks();
    // Disposed before the coalesced flush ran: nothing sent.
    expect(sync).not.toHaveBeenCalled();
  });
});
