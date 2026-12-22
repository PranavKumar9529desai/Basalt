/**
 * Pull-on-visible-view seam (ADR-0139, #454): Backlinks, Outgoing Links,
 * Tags and Assets render inside a real `Workspace` + `LeafPortalHost`
 * against a real `createApp` hub over a fake transport. Visible leaves
 * pull from `app.metadata`; collapsing a dock or switching away from a
 * tab makes vault invalidations perform ZERO transport fetches, and
 * revealing the leaf performs exactly one pull.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Workspace } from "../features/workspace";
import { LeafPortalHost } from "./LeafPortalHost";

type WorkspaceSnapshotV4 = ReturnType<Workspace["serialize"]>;
import {
  clearAppRuntime,
  setAppRuntime,
} from "../shared/actions/appRuntimeRef";
import {
  createApp,
  createWorkspaceEventSink,
  type App,
} from "../shared/app";
import { createFakeTransport, type FakeTransport } from "../shared/app/testing";
import { AssetsView } from "./views/AssetsView";
import { BacklinksView } from "./views/Backlinks";
import { OutgoingLinksView } from "./views/OutgoingLinks";
import { TagsView } from "./views/Tags";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

// Virtualized rows measure the scroll element; jsdom reports 0, so force a
// viewport (same stub as the Tags/Assets view tests).
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get: () => 600,
  });
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get: () => 300,
  });
});

// The asset audit still rides the feature IPC owner (no hub method yet);
// every other read in this seam goes through the fake transport.
const { auditMock } = vi.hoisted(() => ({
  auditMock: vi.fn(async () => ({
    ok: true,
    value: { orphan_count: 0, duplicate_count: 0, assets: [] },
  })),
}));

vi.mock("@workspace/platform", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@workspace/platform")>();
  return {
    ...actual,
    createEndpointTables: (transport: Parameters<typeof actual.createEndpointTables>[0]) => {
      const tables = actual.createEndpointTables(transport);
      return {
        ...tables,
        queries: new Proxy(tables.queries, {
          get(target, prop: string) {
            if (prop === "get_asset_audit") return auditMock;
            if (prop === "get_untagged_notes") {
              return async () => ({ ok: true, value: [] });
            }
            const value = Reflect.get(target, prop);
            return typeof value === "function" ? value.bind(target) : value;
          },
        }),
      };
    },
  };
});

function leafNode(
  id: string,
  type: string,
  state: Record<string, unknown> = {},
) {
  return { id, type: "leaf" as const, state: { type, state } };
}

function snapshot(): WorkspaceSnapshotV4 {
  return {
    version: 4,
    main: {
      id: "pane-main",
      type: "tabs",
      currentTab: 0,
      children: [
        leafNode("md-a", "markdown", { path: "a.md" }),
        leafNode("out-1", "outgoing-links"),
      ],
    },
    left: {
      id: "sidedock-left",
      type: "split",
      direction: "vertical",
      collapsed: false,
      width: 280,
      children: [
        {
          id: "pane-left",
          type: "tabs",
          currentTab: 0,
          children: [leafNode("bl-1", "backlinks")],
        },
      ],
    },
    right: {
      id: "sidedock-right",
      type: "split",
      direction: "vertical",
      collapsed: true,
      width: 300,
      children: [
        {
          id: "pane-right",
          type: "tabs",
          currentTab: 0,
          children: [
            leafNode("tags-1", "tags"),
            leafNode("assets-1", "assets"),
          ],
        },
      ],
    },
    active: "md-a",
  };
}

interface Harness {
  app: App;
  transport: FakeTransport;
  workspace: Workspace;
  root: Root;
  host: HTMLDivElement;
  portalHostEl: HTMLDivElement;
}

let harness: Harness | null = null;

const TAG_ROWS = [{ tag: "ideas", count: 2, recursive: 2 }];
const ASSET_ROWS = [
  {
    path: "_attachments/cat.png",
    file_name: "cat.png",
    file_type: "image",
    mime_type: "image/png",
    size_bytes: 1024,
    content_hash: "hash-cat",
    width: null,
    height: null,
    embeds_by: ["a.md"],
    linked_by: [],
  },
];

async function makeHarness(): Promise<Harness> {
  const transport = createFakeTransport();
  const app = createApp({
    directTransport: transport,
    listen: transport.listen,
    focusTarget: null,
    visibilityTarget: null,
  });
  transport.setResult("get_metadata_bundle", {
    path: "a.md",
    rev: "r",
    generation: 0,
    revision: 0,
    outline: { headings: [], blocks: [] },
    headings: [],
    frontmatter: null,
    backlinks: [
    {
      path: "src.md",
      name: "src.md",
      mentions: [{ line: 1, excerpt: "see a", matchText: "a" }],
    },
      ],
    });
  transport.setResult("get_outgoing_links", [
    {
      rawTarget: "b.md",
      subpath: "",
      resolvedPath: "b.md",
      subpathKind: "none",
      display: "b.md",
      subtext: null,
      targetLine: null,
    },
  ]);
  transport.setResult("get_tag_counts", TAG_ROWS);
  transport.setResult("get_tag_records", []);
  transport.setResult("get_tag_hygiene", { tags: 1, singletons: 0 });
  transport.setResult("get_assets", ASSET_ROWS);
  transport.setResult("get_asset_audit", {
    orphan_count: 0,
    duplicate_count: 0,
    assets: ASSET_ROWS,
  });

  app.views.register({
    type: "markdown",
    component: ({ leaf }: { leaf: { state: Record<string, unknown> } }) => (
      <div className="probe-md">{String(leaf.state.path)}</div>
    ),
  });
  app.views.register({ type: "backlinks", component: BacklinksView });
  app.views.register({ type: "outgoing-links", component: OutgoingLinksView });
  app.views.register({ type: "tags", component: TagsView });
  app.views.register({
    type: "assets",
    component: AssetsView,
    navigation: false,
  });

  const workspace = new Workspace({
    views: app.views,
    events: createWorkspaceEventSink(app.events),
  });

  setAppRuntime({
    app,
    workspace,
    vaultPath: null,
    flush: async () => "clean",
    dispose: () => {},
  });

  const host = document.createElement("div");
  document.body.append(host);
  workspace.attachTo(host);
  act(() => workspace.hydrate(snapshot()));

  const portalHostEl = document.createElement("div");
  document.body.append(portalHostEl);
  const root = createRoot(portalHostEl);
  act(() => {
    root.render(<LeafPortalHost workspace={workspace} app={app} />);
  });

  harness = { app, transport, workspace, root, host, portalHostEl };
  return harness;
}

afterEach(() => {
  if (!harness) return;
  const current = harness;
  harness = null;
  act(() => current.root.unmount());
  clearAppRuntime();
  current.workspace.dispose();
  current.app.dispose();
  current.host.remove();
  current.portalHostEl.remove();
});

function leafEl(id: string): HTMLElement {
  const found = harness?.workspace.getLeafById(id);
  if (!found) throw new Error(`leaf ${id} not found`);
  return found.contentEl;
}

async function flushPromises(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function waitForCalls(
  transport: FakeTransport,
  endpoint: string,
  count: number,
): Promise<void> {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    if (transport.callsTo(endpoint).length >= count) return;
    await flushPromises();
  }
  throw new Error(
    `expected ${count} calls to ${endpoint}, got ${transport.callsTo(endpoint).length}`,
  );
}

function emitVaultChanged(app: App): void {
  act(() => {
    app.events.emit("vault:changed", {
      generation: 1,
      revision: 2,
      origin: "external",
      changes: [],
      truncated: true,
      needsTreeRefresh: true,
      needsLinkRefresh: true,
      needsAssetsRefresh: true,
      paths: new Set<string>(),
    });
    app.events.emit("vault:indexing-complete", { total: 3, duration_ms: 1 });
  });
}

const DERIVED_ENDPOINTS = [
  "get_metadata_bundle",
  "get_outgoing_links",
  "get_tag_counts",
  "get_assets",
];

describe("pull-on-visible-view (App + Workspace seam)", () => {
  it("pulls only visible leaves, fetches nothing while hidden, one pull on reveal", async () => {
    const { app, transport, workspace } = await makeHarness();

    // Mount: left dock expanded (backlinks visible), right collapsed
    // (tags/assets hidden), outgoing behind the markdown tab (hidden).
    await waitForCalls(transport, "get_metadata_bundle", 1);
    await flushPromises();
    expect(transport.callsTo("get_outgoing_links")).toHaveLength(0);
    expect(transport.callsTo("get_tag_counts")).toHaveLength(0);
    expect(transport.callsTo("get_assets")).toHaveLength(0);

    // Hide everything: collapse the left dock too, then invalidate.
    transport.clearCalls();
    act(() => workspace.leftSplit.collapse());
    emitVaultChanged(app);
    await flushPromises();
    await flushPromises();
    for (const endpoint of DERIVED_ENDPOINTS) {
      expect(transport.callsTo(endpoint), endpoint).toHaveLength(0);
    }

    // Fresh data awaits the reveal.
    transport.setResult("get_tag_counts", [
      { tag: "fresh", count: 5, recursive: 5 },
    ]);

    // Reveal: expand both docks, activate outgoing + tags tabs.
    act(() => {
      workspace.leftSplit.expand();
      workspace.rightSplit.expand();
      workspace.setActiveLeaf(workspace.getLeafById("out-1")!);
    });
    await waitForCalls(transport, "get_metadata_bundle", 1);
    await waitForCalls(transport, "get_outgoing_links", 1);
    await waitForCalls(transport, "get_tag_counts", 1);
    await flushPromises();
    expect(transport.callsTo("get_metadata_bundle")).toHaveLength(1);
    expect(transport.callsTo("get_outgoing_links")).toHaveLength(1);
    expect(transport.callsTo("get_tag_counts")).toHaveLength(1);
    // Assets still sits behind the tags tab: zero fetches.
    expect(transport.callsTo("get_assets")).toHaveLength(0);
    expect(leafEl("tags-1").textContent).toContain("fresh");
    expect(leafEl("out-1").textContent).toContain("b.md");

    // Switching the right pane to Assets pulls exactly once.
    act(() => workspace.setActiveLeaf(workspace.getLeafById("assets-1")!));
    await waitForCalls(transport, "get_assets", 1);
    await flushPromises();
    expect(transport.callsTo("get_assets")).toHaveLength(1);
    expect(leafEl("assets-1").textContent).toContain("cat.png");
  });

  it("tracks visibility after a leaf is reparented into another dock", async () => {
    const { app, transport, workspace } = await makeHarness();
    await waitForCalls(transport, "get_metadata_bundle", 1);
    await flushPromises();

    // Move Backlinks from the expanded left dock into the right dock pane
    // behind the Tags tab: hidden there, so invalidations fetch nothing.
    act(() => {
      workspace.moveLeafToSide(workspace.getLeafById("bl-1")!, "right");
      workspace.setActiveLeaf(workspace.getLeafById("tags-1")!, {
        focus: false,
      });
    });
    await flushPromises();
    transport.clearCalls();
    emitVaultChanged(app);
    await flushPromises();
    await flushPromises();
    expect(transport.callsTo("get_metadata_bundle")).toHaveLength(0);

    // Dock expand/collapse bumps reach the reparented leaf: activating it
    // in its new dock pulls exactly once.
    act(() => workspace.setActiveLeaf(workspace.getLeafById("bl-1")!));
    await waitForCalls(transport, "get_metadata_bundle", 1);
    await flushPromises();
    expect(transport.callsTo("get_metadata_bundle")).toHaveLength(1);
    expect(leafEl("bl-1").textContent).toContain("src.md");
  });
});
