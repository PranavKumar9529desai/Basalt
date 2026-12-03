/**
 * Window-edge chrome ownership.
 *
 * The right toggle has two legal hosts and exactly one mounts it: the
 * top-right pane header while the dock is closed, the right dock's top header
 * while it is open (Obsidian's updateFrameless re-parenting). The caption
 * inset follows the same owner.
 */
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DockGroupStrip } from "@workspace/ui/components/dock";
import { TabStrip } from "@workspace/ui/components/tabs";
import { TooltipProvider } from "@workspace/ui/components/ui/tooltip";
import { viewRegistry, type ViewProps } from "@workspace/views";
import { useTabsStore } from "../features/tabs";
import type { UseVaultMutationsReturn } from "../features/vault";
import { CaptionInset, RightDockControl } from "./DockControl";
import { PaneTopBar } from "./PaneTopBar";
import { WorkspaceLayout } from "./WorkspaceLayout";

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

vi.mock("@workspace/platform", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@workspace/platform")>()),
  listen: vi.fn(() => Promise.resolve(() => {})),
  queries: mockQueries(),
}));

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  CatchBoundary: ({ children }: { children: React.ReactNode }) => children,
  useRouter: () => ({ invalidate: vi.fn(), navigate: vi.fn() }),
}));

const noop = () => {};

function pane(
  id: string,
  edge: { isTopLeft?: boolean; isTopRight?: boolean } = {},
) {
  return (
    <PaneTopBar
      paneId={id}
      onSelectTab={noop}
      onCloseTab={noop}
      {...edge}
    />
  );
}

function setDock(collapsed: boolean) {
  useTabsStore.setState((s) => ({
    docks: {
      ...s.docks,
      right: {
        ...(s.docks.right ?? { width: 300, groups: [], tabs: {} }),
        collapsed,
      },
    } as typeof s.docks,
  }));
}

function renderPanes() {
  return render(
    <div className="flex">
      {pane("pane-1", { isTopLeft: true })}
      {pane("pane-2", { isTopRight: true })}
    </div>,
  );
}

describe("workspace edge chrome ownership", () => {
  beforeEach(() => {
    useTabsStore.getState().reset();
  });

  afterEach(cleanup);

  it("mounts one toggle in the top-right pane while the dock is closed", () => {
    setDock(true);
    const { container } = renderPanes();

    const toggles = container.querySelectorAll(
      '[data-workspace-control="dock-right"]',
    );
    expect(toggles).toHaveLength(1);
    expect(toggles[0].closest('[role="tablist"]')).not.toBeNull();
    expect(toggles[0].closest("[data-dock-group-id]")).toBeNull();
  });

  it("keeps the toggle in the pane on Linux while the dock is open", () => {
    setDock(false);
    const { container } = renderPanes();

    const toggles = container.querySelectorAll(
      '[data-workspace-control="dock-right"]',
    );
    expect(toggles).toHaveLength(1);
    expect(toggles[0].closest('[role="tablist"]')).not.toBeNull();
    expect(toggles[0].closest("[data-dock-group-id]")).toBeNull();
  });

  it("keeps the dock header toggle-free on Linux while it owns the inset", () => {
    setDock(false);
    const { container } = render(
      <DockGroupStrip
        tabs={[]}
        groupId="dock-right"
        onActivateTab={noop}
        trailing={
          <>
            <RightDockControl owner="dock" />
            <CaptionInset owner="dock" />
          </>
        }
      />,
    );

    expect(
      container.querySelectorAll('[data-workspace-control="dock-right"]'),
    ).toHaveLength(0);
    expect(container.querySelector("[data-caption-inset]")).not.toBeNull();
  });

  it("moves the toggle into the dock header on macOS while the dock is open", () => {
    document.documentElement.setAttribute("data-platform", "macos");
    setDock(false);
    const { container } = render(
      <DockGroupStrip
        tabs={[]}
        groupId="dock-right"
        onActivateTab={noop}
        trailing={<RightDockControl owner="dock" />}
      />,
    );
    expect(
      container.querySelectorAll('[data-workspace-control="dock-right"]'),
    ).toHaveLength(1);
    document.documentElement.removeAttribute("data-platform");
  });

  it("orders + before the chevron, the toggle, then the caption inset", () => {
    setDock(true);
    render(
      <TabStrip
        tabs={[
          {
            id: "tab-1",
            title: "Note",
            isActive: true,
            canClose: true,
          },
        ]}
        onCreateTab={noop}
        rightSlot={
          <>
            <RightDockControl owner="pane" />
            <CaptionInset owner="pane" />
          </>
        }
      />,
    );

    const plus = screen.getByRole("button", { name: "New tab" });
    const chevron = screen.getByRole("button", { name: "Show all tabs" });
    const toggle = screen.getByRole("button", { name: "Expand right dock" });
    const inset = document.querySelector("[data-caption-inset]");
    const FOLLOWING = Node.DOCUMENT_POSITION_FOLLOWING;
    expect(plus.compareDocumentPosition(chevron) & FOLLOWING).toBe(FOLLOWING);
    expect(chevron.compareDocumentPosition(toggle) & FOLLOWING).toBe(FOLLOWING);
    expect(
      inset && toggle.compareDocumentPosition(inset) & FOLLOWING,
    ).toBe(FOLLOWING);
  });

  it("hides the new-tab button while the pane has no tabs", () => {
    const { queryByRole } = render(<TabStrip tabs={[]} onCreateTab={noop} />);
    expect(queryByRole("button", { name: "New tab" })).toBeNull();
  });

  it("suppresses LeafHeader on folder:// tabs while rendering it on .md tabs", () => {
    viewRegistry.register({
      type: "markdown",
      name: "Markdown",
      extensions: [".md"],
      dataMode: "text",
      canRename: true,
      canToggleMode: true,
      component: ({ tab }: ViewProps) => <div data-stub-leaf={tab.path} />,
    });
    viewRegistry.register({
      type: "base",
      name: "Base",
      extensions: [".base"],
      dataMode: "text",
      component: ({ tab }: ViewProps) => <div data-stub-leaf={tab.path} />,
    });

    const mutations: UseVaultMutationsReturn = {
      ghostNode: null,
      createNoteInline: vi.fn(),
      createFolderInline: vi.fn(),
      clearGhost: vi.fn(),
      renamingNode: null,
      startRename: vi.fn(),
      clearRename: vi.fn(),
      createNote: vi.fn(async () => null),
      createUntitledNote: vi.fn(async () => null),
      createUntitledCanvas: vi.fn(async () => null),
      createUntitledDrawing: vi.fn(async () => null),
      createUntitledKanban: vi.fn(async () => null),
      createUntitledCalendar: vi.fn(async () => null),
      createFolder: vi.fn(async () => null),
      movePaths: vi.fn(async () => true),
      isDeleteConfirmOpen: false,
      setDeleteConfirmOpen: vi.fn(),
      pendingDeletePaths: [],
      pendingDeletePath: null,
      pendingDeleteNames: [],
      pendingDeleteName: "",
      requestDelete: vi.fn(),
      requestDeleteMany: vi.fn(),
      confirmDelete: vi.fn(async () => true),
      isIndexing: false,
      status: null,
      setStatus: vi.fn(),
      pickAndSetVault: vi.fn(async () => undefined),
      reindexVault: vi.fn(async () => undefined),
      createNewVault: vi.fn(async () => true),
      getDefaultVaultParent: vi.fn(async () => null),
      pickVaultParent: vi.fn(async () => null),
      error: null,
      isLoading: false,
    };

    useTabsStore.getState().openTab({
      path: "notes/alpha.md",
      title: "alpha",
      viewType: "markdown",
    });

    const { container } = render(
      <TooltipProvider>
        <WorkspaceLayout vaultPath="/vault" mutations={mutations} />
      </TooltipProvider>,
    );

    expect(container.querySelector('[data-stub-leaf="notes/alpha.md"]')).not.toBeNull();
    expect(container.querySelector("[data-basalt-leaf-title-row]")).not.toBeNull();

    act(() => {
      useTabsStore.getState().openTab({
        path: "folder://projects",
        title: "projects",
        viewType: "base",
      });
    });

    expect(container.querySelector('[data-stub-leaf="folder://projects"]')).not.toBeNull();
    expect(container.querySelector("[data-basalt-leaf-title-row]")).toBeNull();
  });
});
