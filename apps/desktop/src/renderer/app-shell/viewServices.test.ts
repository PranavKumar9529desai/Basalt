import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@workspace/platform", async (importOriginal) => {
  return {
    ...(await importOriginal<typeof import("@workspace/platform")>()),
    queries: mockQueries(),
  };
});

import { createCommandService } from "@workspace/commands/pure";
import type { FlatTreeNode } from "../features/vault/types";
import { createVaultPresentation } from "../shared/app/vaultPresentation";
import { createHostPresentation } from "../shared/app/hostPresentation";
import { EventBus, type App } from "../shared/app";
import { VaultClient } from "../shared/app/VaultClient";
import { createClipboardService } from "../shared/services/clipboardService";
import { createWasmRuntimeService } from "../shared/session/wasmService";
import type { Workspace } from "../features/workspace";
import { createViewServices } from "./viewServices";

const testPresentation = createVaultPresentation();
const testHostPresentation = createHostPresentation();

function testViewServiceDeps() {
  return {
    commands: createCommandService(),
    clipboard: createClipboardService({ getEndpoints: () => ({} as never) }),
    wasm: createWasmRuntimeService(),
    hostPresentation: testHostPresentation,
  };
}

function makeServices(vaultPath: string | null) {
  return createViewServices({
    app: { presentation: testPresentation } as unknown as App,
    workspace: {} as Workspace,
    vaultPath,
    ...testViewServiceDeps(),
  }).services;
}

beforeAll(async () => {
  const { installRealLinkKeyRules } = await import(
    "../features/vault/lib/linkRulesTestUtils"
  );
  testPresentation.vaultTree.setLinkKeyRules(installRealLinkKeyRules());
});

const { mockQueries } = vi.hoisted(() => ({
  mockQueries: () => {
    const hostCall = vi.fn<
      (endpoint: string, args?: unknown) => Promise<unknown>
    >(async () => []);
    return new Proxy(
      {} as Record<string, (...args: unknown[]) => Promise<unknown>>,
      {
        get(_target, endpoint: string) {
          return (...args: unknown[]) =>
            hostCall(endpoint, ...args).then((value) => ({ ok: true, value }));
        },
      },
    );
  },
}));

const key = (entry: string, rank: number) => ({ key: entry, rank });

describe("viewServices - resolveAsset", () => {
  const treeNodes: FlatTreeNode[] = [
    {
      path: "_attachments/photo.png",
      name: "photo.png",
      kind: "file",
      depth: 1,
      childCount: 0,
      linkKeys: [
        key("_attachments/photo.png", 0),
        key("photo.png", 2),
        key("photo", 3),
      ],
    },
    {
      path: "_attachments/IBM MainFrame/IMG.png",
      name: "IMG.png",
      kind: "file",
      depth: 2,
      childCount: 0,
      linkKeys: [key("_attachments/IBM MainFrame/IMG.png", 0)],
    },
    {
      path: "_attachments/widget.html",
      name: "widget.html",
      kind: "file",
      depth: 1,
      childCount: 0,
      linkKeys: [key("_attachments/widget.html", 0), key("widget", 3)],
    },
    {
      path: "_attachments/diagram.svg",
      name: "diagram.svg",
      kind: "file",
      depth: 1,
      childCount: 0,
      linkKeys: [key("_attachments/diagram.svg", 0), key("diagram", 3)],
    },
    {
      path: "folder/duplicate.png",
      name: "duplicate.png",
      kind: "file",
      depth: 1,
      childCount: 0,
      linkKeys: [key("folder/duplicate.png", 0), key("duplicate.png", 2)],
    },
    {
      path: "other/duplicate.png",
      name: "duplicate.png",
      kind: "file",
      depth: 1,
      childCount: 0,
      linkKeys: [key("other/duplicate.png", 0), key("duplicate.png", 2)],
    },
  ];

  beforeEach(() => {
    testPresentation.vaultTree.store.getState().setTreeNodes(treeNodes);
  });

  it("returns null when vaultPath is empty", () => {
    expect(
      makeServices("").resolveAsset?.("_attachments/photo.png"),
    ).toBeNull();
  });

  it("resolves direct vault-relative paths to convertFileSrc asset URLs", () => {
    expect(
      makeServices("/home/user/vault").resolveAsset?.("_attachments/photo.png"),
    ).toBe("asset://localhost//home/user/vault/_attachments/photo.png");
  });

  it("encodes spaces in asset paths", () => {
    expect(
      makeServices("/home/user/vault").resolveAsset?.(
        "_attachments/IBM MainFrame/IMG.png",
      ),
    ).toBe(
      "asset://localhost//home/user/vault/_attachments/IBM%20MainFrame/IMG.png",
    );
  });

  it("resolves filename stem without extension to matching asset", () => {
    expect(makeServices("/home/user/vault").resolveAsset?.("diagram")).toBe(
      "asset://localhost//home/user/vault/_attachments/diagram.svg",
    );
  });

  it("normalizes Windows-style backslashes in vaultPath and targets", () => {
    expect(
      makeServices("C:\\Users\\alice\\vault\\").resolveAsset?.(
        "_attachments\\photo.png",
      ),
    ).toBe("asset://localhost/C:/Users/alice/vault/_attachments/photo.png");
  });

  it("never mints an asset URL for an html widget", () => {
    expect(
      makeServices("/home/user/vault").resolveAsset?.(
        "_attachments/widget.html",
      ),
    ).toBeNull();
    expect(
      makeServices("/home/user/vault").resolveAsset?.("widget"),
    ).toBeNull();
  });

  it("resolves an ambiguous bare name deterministically", () => {
    expect(
      makeServices("/home/user/vault").resolveAsset?.("duplicate.png"),
    ).toBe("asset://localhost//home/user/vault/folder/duplicate.png");
  });

  it("rejects path traversal and absolute paths", () => {
    expect(
      makeServices("/home/user/vault").resolveAsset?.("../secret.png"),
    ).toBeNull();
    expect(
      makeServices("/home/user/vault").resolveAsset?.("/etc/shadow.png"),
    ).toBeNull();
  });
});

describe("viewServices - indexing gate", () => {
  // The indexing snapshot lives on the hub VaultClient (single source);
  // the bundle only projects it, so tests wire a real client to the bus.
  function makeIndexingServices() {
    const events = new EventBus();
    const vault = new VaultClient(
      {
        query: async () => ({}),
        bulk: async () => new Uint8Array(),
        host: async () => ({}),
        listen: () => () => {},
      } as never,
      events,
    );
    const bundle = createViewServices({
      app: { events, vault, presentation: testPresentation } as unknown as App,
      workspace: {} as Workspace,
      vaultPath: "/vault",
      ...testViewServiceDeps(),
    });
    return { events, vault, bundle, services: bundle.services };
  }

  it("tracks indexing progress and fires settled once on completion", () => {
    const { events, services } = makeIndexingServices();
    const settled = vi.fn();
    const off = services.onIndexingSettled?.(settled);

    expect(services.isIndexing?.()).toBe(false);

    events.emit("vault:indexing-progress", {
      total: 100,
      indexed: 40,
      percentage: 40,
      phase: "indexing",
    });
    expect(services.isIndexing?.()).toBe(true);
    expect(settled).not.toHaveBeenCalled();

    events.emit("vault:indexing-complete", { total: 100, duration_ms: 900 });
    expect(services.isIndexing?.()).toBe(false);
    expect(settled).toHaveBeenCalledTimes(1);

    // A second completion without a new run does not re-fire.
    events.emit("vault:indexing-complete", { total: 100, duration_ms: 900 });
    expect(settled).toHaveBeenCalledTimes(1);

    off?.();
  });

  it("fires settled for a fast re-run that completes via 100% progress alone", () => {
    const { events, services } = makeIndexingServices();
    const settled = vi.fn();
    services.onIndexingSettled?.(settled);

    events.emit("vault:indexing-progress", {
      total: 10,
      indexed: 5,
      percentage: 50,
      phase: "indexing",
    });
    events.emit("vault:indexing-complete", { total: 10, duration_ms: 5 });
    expect(settled).toHaveBeenCalledTimes(1);

    // Fast re-run: only a terminal (100%) progress event, no partial events.
    events.emit("vault:indexing-progress", {
      total: 10,
      indexed: 10,
      percentage: 100,
      phase: "complete",
    });
    events.emit("vault:indexing-complete", { total: 10, duration_ms: 5 });
    expect(settled).toHaveBeenCalledTimes(2);

    // Still deduped when no new run intervenes.
    events.emit("vault:indexing-complete", { total: 10, duration_ms: 5 });
    expect(settled).toHaveBeenCalledTimes(2);
  });

  it("settles on 100% progress and on vault reset", () => {
    const { events, services } = makeIndexingServices();
    const settled = vi.fn();
    services.onIndexingSettled?.(settled);

    events.emit("vault:indexing-progress", {
      total: 10,
      indexed: 5,
      percentage: 50,
      phase: "indexing",
    });
    events.emit("vault:indexing-progress", {
      total: 10,
      indexed: 10,
      percentage: 100,
      phase: "complete",
    });
    expect(services.isIndexing?.()).toBe(false);
    expect(settled).toHaveBeenCalledTimes(1);

    events.emit("vault:indexing-progress", {
      total: 10,
      indexed: 5,
      percentage: 50,
      phase: "indexing",
    });
    expect(services.isIndexing?.()).toBe(true);
    events.emit("vault:reset", { ingressEpoch: 2, generation: null, reason: "stage" });
    expect(services.isIndexing?.()).toBe(false);
    expect(settled).toHaveBeenCalledTimes(2);
  });
});

describe("viewServices - onTabStructureChanged", () => {
  it("fires for tab insert/remove/reorder, leaf state changes, and mounted-set changes", () => {
    const events = new EventBus();
    const leafListeners: Array<() => void> = [];
    const leaf = {
      id: "leaf-1",
      onDidChangeState: (cb: () => void) => {
        leafListeners.push(cb);
        return { dispose: () => {} };
      },
    };
    const workspace = {
      getAllLeaves: () => [leaf],
      getActiveNote: () => null,
    } as unknown as Workspace;
    const bundle = createViewServices({
      app: { events, presentation: testPresentation } as unknown as App,
      workspace,
      vaultPath: "/vault",
      ...testViewServiceDeps(),
    });
    const cb = vi.fn();
    const off = bundle.services.onTabStructureChanged(cb);
    events.emit("workspace:tabs-changed", { paneId: "p", kind: "insert" });
    events.emit("workspace:tabs-changed", { paneId: "p", kind: "reorder" });
    events.emit("workspace:tabs-changed", { paneId: "p", kind: "remove" });
    for (const listener of leafListeners) listener();
    events.emit("workspace:leaves-changed", { kind: "mounted" });
    expect(cb).toHaveBeenCalledTimes(5);
    off();
    events.emit("workspace:tabs-changed", { paneId: "p", kind: "remove" });
    expect(cb).toHaveBeenCalledTimes(5);
    bundle.dispose();
  });
});

describe("viewServices - external-only file changes and bundle disposal", () => {
  function makeExternalServices() {
    const events = new EventBus();
    const vault = new VaultClient(
      {
        query: async () => ({}),
        bulk: async () => new Uint8Array(),
        host: async () => ({}),
        listen: () => () => {},
      } as never,
      events,
    );
    const bundle = createViewServices({
      app: { events, vault, presentation: testPresentation } as unknown as App,
      workspace: {} as Workspace,
      vaultPath: "/vault",
      ...testViewServiceDeps(),
    });
    return { events, vault, bundle, services: bundle.services };
  }

  function batchView(path: string) {
    return {
      generation: 1,
      revision: 1,
      origin: "external" as const,
      truncated: false,
      needsTreeRefresh: false,
      needsLinkRefresh: false,
      paths: new Set([path]),
      changes: [
        {
          path,
          oldPath: null,
          kind: "modified" as const,
          mtime: null,
          tagsChanged: false,
          linksChanged: false,
          structural: false,
        },
      ],
    };
  }

  it("delivers only external batches to onFileChanged — own/app batches cause no editor work", () => {
    const { events, services } = makeExternalServices();
    const handler = vi.fn();
    const off = services.onFileChanged?.(handler);
    if (!off) throw new Error("onFileChanged subscription missing");

    // App-origin self-writes classify onto `vault:changed` only (ingress),
    // so the editor seam stays silent for them.
    events.emit("vault:changed", batchView("a.md"));
    expect(handler).not.toHaveBeenCalled();

    events.emit("vault:external-changed", batchView("a.md"));
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0]?.[0]?.paths).toEqual(new Set(["a.md"]));

    off();
    events.emit("vault:external-changed", batchView("a.md"));
    expect(handler).toHaveBeenCalledTimes(1);
    expect(events.listenerCount("vault:external-changed")).toBe(0);
  });

  it("drops handed-out subscriptions when the bundle is disposed", () => {
    const { events, bundle, services } = makeExternalServices();
    const handler = vi.fn();
    const settled = vi.fn();
    services.onFileChanged?.(handler);
    const offSettled = services.onIndexingSettled?.(settled);
    expect(events.listenerCount("vault:external-changed")).toBe(1);

    bundle.dispose();
    expect(events.listenerCount("vault:external-changed")).toBe(0);

    events.emit("vault:external-changed", batchView("a.md"));
    events.emit("vault:indexing-progress", {
      total: 10,
      indexed: 5,
      percentage: 50,
      phase: "indexing",
    });
    events.emit("vault:indexing-complete", { total: 10, duration_ms: 5 });
    expect(handler).not.toHaveBeenCalled();
    expect(settled).not.toHaveBeenCalled();

    // Consumer-side unsubscribe after bundle disposal is a safe no-op.
    expect(() => offSettled?.()).not.toThrow();
    // New subscriptions on a disposed bundle refuse to register.
    const late = vi.fn();
    services.onFileChanged?.(late);
    expect(events.listenerCount("vault:external-changed")).toBe(0);
    events.emit("vault:external-changed", batchView("a.md"));
    expect(late).not.toHaveBeenCalled();
  });

  it("fires onVaultChanged on any batch and onVaultLinksChanged only on typed sub-events", () => {
    const { events, services } = makeExternalServices();
    const seen: string[] = [];
    const offAny = services.onVaultChanged?.(() => seen.push("any"));
    const offLinks = services.onVaultLinksChanged?.(() => seen.push("links"));
    if (!offAny || !offLinks) throw new Error("vault-change subscriptions missing");

    // A plain accepted batch (no typed sub-event) reaches only the
    // any-origin seam that Bases/folder rows ride.
    events.emit("vault:changed", batchView("a.md"));
    expect(seen).toEqual(["any"]);

    events.emit("vault:links-changed", batchView("a.md"));
    events.emit("vault:structure-changed", batchView("a.md"));
    expect(seen).toEqual(["any", "links", "links"]);

    events.emit("vault:reset", { ingressEpoch: 1, generation: null, reason: "test" });
    expect(seen).toEqual(["any", "links", "links", "any", "links"]);

    offAny();
    offLinks();
    events.emit("vault:changed", batchView("a.md"));
    events.emit("vault:links-changed", batchView("a.md"));
    expect(seen).toEqual(["any", "links", "links", "any", "links"]);
  });
});

describe("viewServices - ViewStateRegistry single owner", () => {
  it("exposes app.viewStates directly without legacy duplicate setters or drain methods", async () => {
    const { ViewStateRegistry } = await import("@workspace/app-api");
    const viewStates = new ViewStateRegistry();
    const bundle = createViewServices({
      app: { viewStates, presentation: testPresentation } as unknown as App,
      workspace: {} as Workspace,
      vaultPath: "/vault",
      ...testViewServiceDeps(),
    });

    expect(bundle.services.viewStates).toBe(viewStates);
    expect("setTabViewState" in bundle.services).toBe(false);
    expect("persistFileViewState" in bundle.services).toBe(false);
    expect("drainFileViewStates" in bundle).toBe(false);
    bundle.dispose();
  });

  it("rekeys pending view states in app.viewStates when runPathMove moves files", async () => {
    const { ViewStateRegistry } = await import("@workspace/app-api");
    const viewStates = new ViewStateRegistry();
    viewStates.recordFileState("old.canvas", {
      type: "canvas",
      pan: { x: 10, y: 20 },
      zoom: 1.5,
    });
    const bundle = createViewServices({
      app: { viewStates, presentation: testPresentation } as unknown as App,
      workspace: {} as Workspace,
      vaultPath: "/vault",
      ...testViewServiceDeps(),
    });

    await bundle.services.runPathMove?.(async () => [
      { from: "old.canvas", to: "new.canvas" },
    ]);

    expect(viewStates.getPendingFileState("old.canvas")).toBeUndefined();
    expect(viewStates.getPendingFileState("new.canvas")).toEqual({
      type: "canvas",
      pan: { x: 10, y: 20 },
      zoom: 1.5,
    });
    bundle.dispose();
  });

  it("tracks onVaultTreeChanged and reads dynamic app.vault.vaultPath", () => {
    const events = new EventBus();
    const vault = new VaultClient({} as never, events);
    vault.setSessionInfo({ vaultPath: "/vault/one", bootReady: true });
    const bundle = createViewServices({
      app: { vault, events, presentation: testPresentation } as unknown as App,
      workspace: {} as Workspace,
      vaultPath: "/vault/stale",
      ...testViewServiceDeps(),
    });

    expect(bundle.services.vaultPath).toBe("/vault/one");
    expect(bundle.services.resolveAsset?.("_attachments/photo.png")).toBe(
      "asset://localhost//vault/one/_attachments/photo.png",
    );

    vault.setSessionInfo({ vaultPath: "/vault/two", bootReady: true });
    expect(bundle.services.vaultPath).toBe("/vault/two");
    expect(bundle.services.resolveAsset?.("_attachments/photo.png")).toBe(
      "asset://localhost//vault/two/_attachments/photo.png",
    );

    vault.setSessionInfo({ vaultPath: null, bootReady: false });
    expect(bundle.services.vaultPath).toBeNull();
    expect(bundle.services.resolveAsset?.("_attachments/photo.png")).toBeNull();

    const treeChanged = vi.fn();
    bundle.services.onVaultTreeChanged?.(treeChanged);
    testPresentation.vaultTree.store.getState().setTreeNodes([
      {
        path: "a.md",
        name: "a.md",
        kind: "file",
        depth: 0,
        childCount: 0,
      },
    ]);
    expect(treeChanged).toHaveBeenCalledTimes(1);

    bundle.dispose();
    testPresentation.vaultTree.store.getState().setTreeNodes([
      {
        path: "b.md",
        name: "b.md",
        kind: "file",
        depth: 0,
        childCount: 0,
      },
    ]);
    expect(treeChanged).toHaveBeenCalledTimes(1);
  });
});
