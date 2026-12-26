// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EventBus,
  ViewStateRegistry,
  type AppHub,
} from "@workspace/app-api";
import { Workspace } from "../../features/workspace";
import { createWorkspaceEventSink, ViewRegistry } from "../../shared/app";
import type { App } from "../../shared/app/App";
import { ViewHost } from "../viewHost";
import { createHtmlWidgetBasaltView } from "./htmlWidgetView";

const mocks = vi.hoisted(() => ({
  mintWidget: vi.fn(),
}));

vi.mock("@workspace/platform", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@workspace/platform")>();
  return {
    ...actual,
    mintWidget: mocks.mintWidget,
    createBrowserTransport: () => ({}),
    createEndpointTables: () => ({}),
  };
});

function sourceTransport(content: string) {
  return {
    send: vi.fn(async (command: string) =>
      command === "open_note"
        ? { ok: true as const, value: content }
        : { ok: true as const, value: undefined },
    ),
  };
}

function makeHarness() {
  const events = new EventBus();
  const views = new ViewRegistry();
  const viewStates = new ViewStateRegistry();
  const workspace = new Workspace({
    views,
    events: createWorkspaceEventSink(events),
  });
  const app = { events, views, viewStates, workspace } as unknown as App & AppHub;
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

describe("createHtmlWidgetBasaltView on ViewHost", () => {
  beforeEach(() => {
    mocks.mintWidget.mockReset();
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("mounts as a native BasaltView using widget:// only, toggles source/reload, handles Escape, and disposes", async () => {
    const onOpenSystem = vi.fn();
    mocks.mintWidget.mockResolvedValue("widget://opaque-1/index.html");
    const transport = sourceTransport("<script>alert(1)</script>");
    const { views, workspace, host, cleanup } = makeHarness();

    views.register({
      type: "html-widget",
      name: "HTML Widget",
      createView: () =>
        createHtmlWidgetBasaltView({
          onOpenSystem,
          endpoints: () => ({}) as never,
          transport: () => transport as never,
        }),
    });

    const leaf = workspace.getLeaf({
      viewType: "html-widget",
      state: { path: "widgets/card.html" },
      newTab: true,
    });
    document.body.appendChild(leaf.contentEl);

    expect(host.isMounted(leaf.id)).toBe(true);
    const frame = await vi.waitFor(() => {
      const el = leaf.contentEl.querySelector("iframe");
      expect(el).not.toBeNull();
      return el!;
    });
    expect(frame.getAttribute("src")).toBe("widget://opaque-1/index.html");
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
    expect(leaf.contentEl.innerHTML).not.toContain("asset://");

    // Escape returns focus from frame to Source button.
    frame.focus();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    const sourceBtn = Array.from(leaf.contentEl.querySelectorAll("button")).find(
      (b) => b.textContent === "Source",
    );
    expect(sourceBtn).toBeDefined();
    expect(document.activeElement).toBe(sourceBtn);

    // Reload replaces iframe node.
    const reloadBtn = Array.from(leaf.contentEl.querySelectorAll("button")).find(
      (b) => b.textContent === "Reload",
    );
    reloadBtn!.click();
    const secondFrame = leaf.contentEl.querySelector("iframe");
    expect(secondFrame).not.toBe(frame);

    // Source renders raw text safely.
    sourceBtn!.click();
    const pre = await vi.waitFor(() => {
      const el = leaf.contentEl.querySelector("pre");
      expect(el).not.toBeNull();
      return el!;
    });
    expect(pre.textContent).toBe("<script>alert(1)</script>");
    expect(pre.querySelector("script")).toBeNull();

    // Update state path re-mints widget URL and switches back to preview.
    mocks.mintWidget.mockResolvedValueOnce("widget://opaque-2/index.html");
    leaf.setViewState({ state: { path: "widgets/other.html" } });
    const nextFrame = await vi.waitFor(() => {
      const el = leaf.contentEl.querySelector("iframe");
      expect(el?.getAttribute("src")).toBe("widget://opaque-2/index.html");
      return el!;
    });
    expect(nextFrame.getAttribute("title")).toBe("other.html");

    cleanup();
    expect(leaf.contentEl.querySelector("[data-basalt-html-widget]")).toBeNull();
  });

  it("renders fallback with vanilla Open in system button when mint refuses", async () => {
    const onOpenSystem = vi.fn();
    mocks.mintWidget.mockResolvedValue(null);
    const { views, workspace, cleanup } = makeHarness();

    views.register({
      type: "html-widget",
      name: "HTML Widget",
      createView: () =>
        createHtmlWidgetBasaltView({
          onOpenSystem,
          endpoints: () => ({}) as never,
          transport: () => ({}) as never,
        }),
    });

    const leaf = workspace.getLeaf({
      viewType: "html-widget",
      state: { path: "widgets/blocked.html" },
      newTab: true,
    });

    const btn = await vi.waitFor(() => {
      const el = Array.from(leaf.contentEl.querySelectorAll("button")).find((b) =>
        /open in system/i.test(b.textContent ?? ""),
      );
      expect(el).toBeDefined();
      return el!;
    });
    expect(leaf.contentEl.querySelector("iframe")).toBeNull();
    btn.click();
    expect(onOpenSystem).toHaveBeenCalledWith("widgets/blocked.html");
    cleanup();
  });
});
