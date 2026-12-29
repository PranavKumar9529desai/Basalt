import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VaultChangeBatch } from "@workspace/platform";
import type { EditorViewServices } from "../../features/editor/types";
import { registerAppViews } from "../../app-shell/registrations";
import { createApp, type App } from "./index";
import { createFakeTransport, type FakeTransport } from "./testing";
import type { FocusTargetLike } from "./types";

class FakeTarget implements FocusTargetLike {
  visibilityState = "visible";
  private byType = new Map<string, Set<(event: Event) => void>>();

  addEventListener(type: string, listener: (event: Event) => void): void {
    let set = this.byType.get(type);
    if (!set) {
      set = new Set();
      this.byType.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: (event: Event) => void): void {
    this.byType.get(type)?.delete(listener);
  }

  dispatch(type: string): void {
    for (const listener of Array.from(this.byType.get(type) ?? [])) {
      listener(new Event(type));
    }
  }

  count(): number {
    let total = 0;
    for (const set of this.byType.values()) total += set.size;
    return total;
  }
}

function makeBatch(
  overrides: Partial<VaultChangeBatch> = {},
): VaultChangeBatch {
  return {
    generation: 1,
    revision: 1,
    origin: "external",
    changes: [
      {
        path: "notes/a.md",
        oldPath: null,
        kind: "modified",
        mtime: null,
        tagsChanged: false,
        linksChanged: true,
        structural: false,
      },
    ],
    truncated: false,
    needsTreeRefresh: false,
    needsLinkRefresh: true,
    ...overrides,
  };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("createApp", () => {
  let transport: FakeTransport;
  let focusTarget: FakeTarget;
  let visibilityTarget: FakeTarget;
  let app: App;

  beforeEach(() => {
    transport = createFakeTransport();
    focusTarget = new FakeTarget();
    visibilityTarget = new FakeTarget();
    app = createApp({ directTransport: transport, listen: transport.listen, focusTarget, visibilityTarget });
  });

  afterEach(() => {
    app.dispose();
  });

  it("constructs the full hub around the injected transport", () => {
    expect(app.directTransport).toBe(transport);
    // One ingress focus listener, four vault client feeds, one plugin host
    // reset feed, one search reset feed, and one graph reset feed.
    expect(app.events.listenerCount()).toBe(8);
    expect(app.workspace).toBeUndefined();
    expect(app.keymap).toBeUndefined();
    expect(app.vault).toBeDefined();
    expect(app.endpoints).toBeDefined();
    expect(app.views).toBeDefined();
    expect(app.settings).toBeDefined();
    expect(app.plugins).toBeDefined();
    expect(app.search).toBeDefined();
    expect(app.tagRecords).toBeDefined();
    expect(app.graphSessions).toBeDefined();
    expect(transport.listenerCount()).toBe(5);
    expect(focusTarget.count()).toBe(1);
    expect(visibilityTarget.count()).toBe(1);
  });

  it("carries workspace and keymap slots attached by the wiring layer", () => {
    const workspace = { kind: "workspace" };
    const keymap = { kind: "keymap" };
    const wired = createApp({
      directTransport: transport,
      listen: transport.listen,
      focusTarget: null,
      visibilityTarget: null,
      workspace,
      keymap,
    });

    expect(wired.workspace).toBe(workspace);
    expect(wired.keymap).toBe(keymap);
    wired.dispose();
  });

  it("disposes deterministically with no leaked listeners", () => {
    const seen: string[] = [];
    app.events.on("vault:changed", () => seen.push("changed"));
    app.views.register({ type: "markdown" });

    app.dispose();
    app.dispose();

    expect(transport.listenerCount()).toBe(0);
    expect(focusTarget.count()).toBe(0);
    expect(visibilityTarget.count()).toBe(0);
    expect(app.events.listenerCount()).toBe(0);
    expect(app.views.getAll()).toEqual([]);

    transport.emit("vault://batch-file-changed", makeBatch());
    focusTarget.dispatch("focus");
    expect(seen).toEqual([]);
  });

  it("forwards indexing-complete and theme bundle events", () => {
    const indexing: unknown[] = [];
    const themes: unknown[] = [];
    app.events.on("vault:indexing-complete", (payload) =>
      indexing.push(payload),
    );
    app.events.on("theme:bundle-updated", (payload) => themes.push(payload));

    transport.emit("vault://indexing-complete", { total: 3, duration_ms: 9 });
    transport.emit("theme:bundle-updated", {
      compiledCss: "css",
      enabledSnippets: ["x"],
      customTheme: null,
      mtimes: {},
    });

    expect(indexing).toEqual([{ total: 3, duration_ms: 9 }]);
    expect(themes).toEqual([
      {
        compiledCss: "css",
        enabledSnippets: ["x"],
        customTheme: null,
        mtimes: {},
      },
    ]);
  });

  it("accepts post-reset indexing events on framed transport while enforcing tagged generation mismatches", () => {
    const progress: unknown[] = [];
    const complete: unknown[] = [];
    app.events.on("vault:indexing-progress", (payload) =>
      progress.push(payload),
    );
    app.events.on("vault:indexing-complete", (payload) =>
      complete.push(payload),
    );

    transport.emit("vault://indexing-progress", {
      total: 4,
      indexed: 1,
      percentage: 25,
      phase: "indexing",
    });
    expect(progress).toHaveLength(1);

    app.resetIngressEpoch("vault-switch");
    transport.emit("vault://indexing-progress", {
      total: 4,
      indexed: 3,
      percentage: 75,
      phase: "indexing",
    });
    transport.emit("vault://indexing-complete", { total: 4, duration_ms: 9 });
    expect(progress).toHaveLength(2);
    expect(complete).toHaveLength(1);
    expect(app.vault.isIndexing).toBe(false);

    transport.emit("vault::stage", { generation: 2, stage: "ready" });
    transport.emit("vault://indexing-progress", {
      total: 6,
      indexed: 2,
      percentage: 33,
      phase: "indexing",
      generation: 1,
    });
    expect(progress).toHaveLength(2);
    expect(app.vault.isIndexing).toBe(false);
    transport.emit("vault://indexing-progress", {
      total: 6,
      indexed: 2,
      percentage: 33,
      phase: "indexing",
      generation: 2,
    });
    expect(progress).toHaveLength(3);
    expect(app.vault.isIndexing).toBe(true);
  });

  it("drops generation-tagged indexing events that mismatch the current generation", () => {
    const progress: unknown[] = [];
    app.events.on("vault:indexing-progress", (payload) =>
      progress.push(payload),
    );

    transport.emit("vault::stage", { generation: 3, stage: "ready" });
    transport.emit("vault://indexing-progress", {
      total: 4,
      indexed: 1,
      percentage: 25,
      phase: "indexing",
      generation: 2,
    });
    transport.emit("vault://indexing-progress", {
      total: 4,
      indexed: 2,
      percentage: 50,
      phase: "indexing",
      generation: 3,
    });

    expect(progress).toEqual([
      {
        total: 4,
        indexed: 2,
        percentage: 50,
        phase: "indexing",
        generation: 3,
      },
    ]);
  });

  it("coalesces a burst of focus signals into one revision pull", async () => {
    transport.setResult("get_vault_revision", { generation: 1, revision: 3 });
    const revalidated: unknown[] = [];
    app.events.on("vault:revalidated", (payload) => revalidated.push(payload));

    app.events.emit("app:focus");
    focusTarget.dispatch("focus");
    visibilityTarget.dispatch("visibilitychange");
    await flush();

    expect(transport.callsTo("get_vault_revision")).toHaveLength(1);
    expect(revalidated).toEqual([
      { generation: 1, revision: 3, previousRevision: 0 },
    ]);

    app.events.emit("app:focus");
    focusTarget.dispatch("focus");
    await flush();

    expect(transport.callsTo("get_vault_revision")).toHaveLength(2);
    expect(revalidated).toHaveLength(1);

    transport.setResult("get_vault_revision", { generation: 1, revision: 4 });
    app.requestFocusCheck();
    visibilityTarget.dispatch("visibilitychange");
    await flush();

    expect(transport.callsTo("get_vault_revision")).toHaveLength(3);
    expect(revalidated).toEqual([
      { generation: 1, revision: 3, previousRevision: 0 },
      { generation: 1, revision: 4, previousRevision: 3 },
    ]);
  });

  it("keeps app-origin self-writes off the external-change path", () => {
    const changed: number[] = [];
    const external: number[] = [];
    app.events.on("vault:changed", (batch) => changed.push(batch.revision));
    app.events.on("vault:external-changed", (batch) =>
      external.push(batch.revision),
    );

    transport.emit(
      "vault://batch-file-changed",
      makeBatch({ origin: "app", revision: 1 }),
    );
    transport.emit(
      "vault://batch-file-changed",
      makeBatch({ origin: "external", revision: 2 }),
    );
    transport.emit(
      "vault://batch-file-changed",
      makeBatch({ origin: "external", revision: 2 }),
    );

    expect(changed).toEqual([1, 2]);
    expect(external).toEqual([2]);
  });

  it("resets the ingress epoch so a respawned core at generation 1 flows again", () => {
    const changed: number[] = [];
    const resets: unknown[] = [];
    app.events.on("vault:changed", (batch) =>
      changed.push(batch.generation * 10 + batch.revision),
    );
    app.events.on("vault:reset", (payload) => resets.push(payload));

    transport.emit(
      "vault://batch-file-changed",
      makeBatch({ generation: 5, revision: 1 }),
    );
    transport.emit(
      "vault://batch-file-changed",
      makeBatch({ generation: 4, revision: 2 }),
    );
    expect(changed).toEqual([51]);

    app.resetIngressEpoch("core-respawn");
    transport.emit(
      "vault://batch-file-changed",
      makeBatch({ generation: 1, revision: 1 }),
    );

    expect(changed).toEqual([51, 11]);
    expect(resets).toEqual([
      { ingressEpoch: 1, generation: null, reason: "core-respawn" },
    ]);
  });

  it("adopts a lower generation reported by the focus pull after a respawn", async () => {
    const changed: number[] = [];
    const resets: unknown[] = [];
    app.events.on("vault:changed", (batch) => changed.push(batch.revision));
    app.events.on("vault:reset", (payload) => resets.push(payload));

    transport.emit(
      "vault://batch-file-changed",
      makeBatch({ generation: 5, revision: 7 }),
    );
    transport.setResult("get_vault_revision", { generation: 1, revision: 2 });
    app.events.emit("app:focus");
    await flush();

    transport.emit(
      "vault://batch-file-changed",
      makeBatch({ generation: 1, revision: 3 }),
    );

    expect(changed).toEqual([7, 3]);
    expect(resets).toEqual([
      { ingressEpoch: 1, generation: 1, reason: "focus-reconcile" },
    ]);
  });

  it("adopts a respawned core from its boot stage", () => {
    const changed: number[] = [];
    const stages: unknown[] = [];
    app.events.on("vault:changed", (batch) => changed.push(batch.revision));
    app.events.on("vault:stage", (payload) => stages.push(payload));

    transport.emit(
      "vault://batch-file-changed",
      makeBatch({ generation: 5, revision: 1 }),
    );
    transport.emit("vault::stage", { generation: 1, stage: "ready" });
    transport.emit("vault::stage", { generation: 1, stage: "ready" });
    transport.emit(
      "vault://batch-file-changed",
      makeBatch({ generation: 1, revision: 1 }),
    );

    expect(stages).toEqual([{ generation: 1, stage: "ready" }]);
    expect(changed).toEqual([1, 1]);
  });

  it("ignores a focus pull that resolves after resetEpoch", async () => {
    let resolveRevision: (value: unknown) => void = () => {};
    const pending = new Promise<unknown>((resolve) => {
      resolveRevision = resolve;
    });
    transport.setResult("get_vault_revision", () => pending);
    const revalidated: unknown[] = [];
    const resets: unknown[] = [];
    app.events.on("vault:revalidated", (payload) => revalidated.push(payload));
    app.events.on("vault:reset", (payload) => resets.push(payload));

    app.requestFocusCheck();
    await flush();
    expect(transport.callsTo("get_vault_revision")).toHaveLength(1);

    app.resetIngressEpoch("vault-switch");
    resolveRevision({ generation: 5, revision: 9 });
    await flush();

    expect(revalidated).toEqual([]);
    expect(resets).toEqual([
      { ingressEpoch: 1, generation: null, reason: "vault-switch" },
    ]);

    // The discarded pull clears the in-flight slot for the next check.
    transport.setResult("get_vault_revision", { generation: 5, revision: 4 });
    app.requestFocusCheck();
    await flush();
    expect(revalidated).toEqual([
      { generation: 5, revision: 4, previousRevision: 0 },
    ]);
  });

  it("ignores a focus pull that resolves after dispose", async () => {
    let resolveRevision: (value: unknown) => void = () => {};
    const pending = new Promise<unknown>((resolve) => {
      resolveRevision = resolve;
    });
    transport.setResult("get_vault_revision", () => pending);
    const emitSpy = vi.spyOn(app.events, "emit");

    app.requestFocusCheck();
    await flush();
    expect(transport.callsTo("get_vault_revision")).toHaveLength(1);

    app.dispose();
    emitSpy.mockClear();
    resolveRevision({ generation: 5, revision: 9 });
    await flush();

    expect(emitSpy).not.toHaveBeenCalledWith(
      "vault:revalidated",
      expect.anything(),
    );
    expect(emitSpy).not.toHaveBeenCalledWith("vault:reset", expect.anything());
  });

  it("adopts initial generation on first stage and focus pull without emitting vault:reset", async () => {
    const resets: unknown[] = [];
    const stages: unknown[] = [];
    app.events.on("vault:reset", (payload) => resets.push(payload));
    app.events.on("vault:stage", (payload) => stages.push(payload));

    transport.emit("vault::stage", { generation: 1, stage: "ready" });
    transport.setResult("get_vault_revision", { generation: 1, revision: 0 });
    app.requestFocusCheck();
    await flush();

    expect(stages).toEqual([{ generation: 1, stage: "ready" }]);
    expect(resets).toEqual([]);
  });

  it("registers every built-in view with a title, glyph, and navigation flag", () => {
    const dispose = registerAppViews(app, {
      services: {} as EditorViewServices,
      presentation: app.presentation,
      getEscapeRoot: async () => {
        throw new Error("vendor escape root not used");
      },
    });

    const builtins: Array<{
      type: string;
      glyph: string;
      navigation: boolean;
    }> = [
      { type: "editor-lens", glyph: "gauge", navigation: false },
      { type: "file-explorer", glyph: "files", navigation: false },
      { type: "search", glyph: "search", navigation: false },
      { type: "bookmarks", glyph: "bookmark", navigation: false },
      { type: "recent-files", glyph: "clock", navigation: false },
      { type: "backlinks", glyph: "links-coming-in", navigation: false },
      { type: "outgoing-links", glyph: "links-going-out", navigation: false },
      { type: "tags", glyph: "tags", navigation: false },
      { type: "daily-calendar", glyph: "calendar-days", navigation: false },
      { type: "empty", glyph: "file-text", navigation: false },
      { type: "markdown", glyph: "file-text", navigation: true },
      { type: "graph", glyph: "git-fork", navigation: true },
      { type: "canvas", glyph: "layout-dashboard", navigation: true },
      { type: "drawing", glyph: "pencil", navigation: true },
      { type: "asset", glyph: "photo", navigation: true },
      { type: "folder", glyph: "folder", navigation: true },
      { type: "base", glyph: "table", navigation: true },
      { type: "kanban", glyph: "kanban", navigation: true },
      { type: "calendar", glyph: "calendar-days", navigation: true },
    ];

    for (const { type, glyph, navigation } of builtins) {
      expect(app.views.get(type)?.title, type).toBeTruthy();
      expect(app.views.getIcon(type), type).toBe(glyph);
      expect(app.views.isNavigation(type), type).toBe(navigation);
    }

    dispose();
  });
});
