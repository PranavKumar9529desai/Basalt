// @vitest-environment jsdom
import {
  EventBus,
  ViewStateRegistry,
  type AppHub,
} from "@workspace/app-api";
import { createAgent } from "@workspace/ui/components/ui/agent";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Workspace } from "../../features/workspace";
import { createWorkspaceEventSink, ViewRegistry } from "../../shared/app";
import type { App } from "../../shared/app/App";
import { ViewHost } from "../viewHost";
import { createEmptyTabBasaltView } from "./EmptyTabView.native";

function makeHarness(executeCommand: ReturnType<typeof vi.fn>) {
  const events = new EventBus();
  const views = new ViewRegistry();
  const viewStates = new ViewStateRegistry();
  const workspace = new Workspace({
    views,
    events: createWorkspaceEventSink(events),
  });
  const app = {
    events,
    views,
    viewStates,
    workspace,
    commands: { execute: executeCommand },
  } as unknown as App & AppHub;
  const host = new ViewHost({
    app,
    workspace,
    shouldManage: (type) => views.isNative(type),
  });
  return {
    views,
    workspace,
    host,
    cleanup: () => {
      host.dispose();
      workspace.dispose();
      views.dispose();
      viewStates.clear();
      events.clear();
    },
  };
}

describe("createEmptyTabBasaltView on ViewHost", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("mounts natively with all quick actions, agent parity, command execution, and clean dispose", async () => {
    const agent = createAgent({ allow: () => true });
    const execute = vi.fn();
    const { views, workspace, host, cleanup } = makeHarness(execute);

    views.register({
      type: "empty",
      name: "New tab",
      createView: () => createEmptyTabBasaltView(),
    });

    const leaf = workspace.getLeaf({
      viewType: "empty",
      state: {},
      newTab: true,
    });
    document.body.appendChild(leaf.contentEl);
    await Promise.resolve();

    expect(host.isMounted(leaf.id)).toBe(true);
    expect(leaf.contentEl.querySelector("[data-basalt-empty-tab]")).not.toBeNull();

    const buttons = Array.from(leaf.contentEl.querySelectorAll("button"));
    expect(buttons).toHaveLength(4);

    const snapshot = agent.snapshot();
    for (const [label, command] of [
      ["New note", "app:new-file"],
      ["New base", "bases:create"],
      ["New canvas", "app:new-canvas"],
      ["Go to file", "switcher:open"],
    ] as const) {
      const entry = snapshot.find((item) => item.label === label);
      expect(entry?.component).toBe("button");
      const res = await agent.act({
        steps: [{ ref: entry!.ref, action: "press" }],
      });
      expect(res.ok).toBe(true);
      expect(execute).toHaveBeenLastCalledWith(command);
    }

    expect(execute).toHaveBeenCalledTimes(4);
    expect(leaf.contentEl.textContent).toContain("Ctrl + N");
    expect(leaf.contentEl.textContent).toContain("Ctrl + O");

    cleanup();
    expect(leaf.contentEl.querySelector("[data-basalt-empty-tab]")).toBeNull();
  });
});
