// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createAgent } from "@workspace/ui/components/ui/agent";

import { createSearchController } from "../lib/searchController";
import type { PreviewDeps, SearchAppLike } from "../types";
import { mountSearchModal } from "./SearchModal.native";

const previewDeps: PreviewDeps = {
  parseFrontmatter: () => null,
  runQuery: async () => ({ columns: [], rows: [], total: 0 }),
  runTasksQuery: async () => ({ columns: [], rows: [], total: 0 }),
  resolveAsset: () => null,
  onOpenLink: () => undefined,
  openExternalLink: () => undefined,
};

function makeApp(search: ReturnType<typeof createSearchController>) {
  const events = new Map<string, Set<(payload: unknown) => void>>();
  const app = {
    events: {
      on: (topic: string, listener: (payload: unknown) => void) => {
        let set = events.get(topic);
        if (!set) events.set(topic, (set = new Set()));
        set.add(listener);
        return () => set!.delete(listener);
      },
    },
    search,
  } as unknown as SearchAppLike;
  return { app, events };
}

function seedSearch(search: ReturnType<typeof createSearchController>) {
  search.setState({
    isSearchOpen: true,
    searchQuery: "needle",
    searchResults: [
      {
        path: "notes/alpha.md",
        title: "Alpha",
        leafKind: "markdown",
        score: 10,
        matches: [
          {
            lineNumber: 2,
            text: "needle alpha",
            highlights: [{ start: 0, end: 6 }],
            contextBefore: [],
            contextAfter: [],
          },
        ],
      },
    ],
    searchTotalHits: 1,
    searchSelectedIndex: 0,
    isSearchLoading: false,
    searchError: null,
    previewPath: "notes/alpha.md",
    previewText: "",
    isPreviewLoading: false,
    previewError: null,
  });
}

describe("native SearchModal", () => {
  beforeAll(() => {
    if (typeof Element.prototype.getAnimations !== "function") {
      Element.prototype.getAnimations = () => [];
    }
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("opens from the store, exposes agent labels and rows, opens a hit, and cleans up listeners", async () => {
    const search = createSearchController();
    const { app, events } = makeApp(search);
    seedSearch(search);
    const onOpen = vi.fn();
    const handle = mountSearchModal({ app, onOpen, previewDeps });

    const dialog = document.querySelector<HTMLElement>("[data-search-dialog]");
    expect(dialog).not.toBeNull();
    const input = document.querySelector<HTMLInputElement>(
      'input[aria-controls="search-result-list"]',
    );
    expect(input?.value).toBe("needle");
    expect(input?.getAttribute("aria-activedescendant")).toBe("search-result-0");
    expect(document.getElementById("search-result-list")?.getAttribute("role")).toBe(
      "listbox",
    );

    await Promise.resolve();
    const agent = createAgent({ allow: () => true });
    const labels = agent.snapshot().map((entry) => entry.label);
    expect(labels).toContain("Search in vault");
    expect(labels).toContain("Match case");

    const row = document.getElementById("search-result-0");
    expect(row?.getAttribute("role")).toBe("option");
    row!.click();
    expect(onOpen).toHaveBeenCalledWith("notes/alpha.md", {
      line: 2,
    });
    expect(search.getState().isSearchOpen).toBe(false);
    expect(document.querySelector("[data-search-dialog]")).toBeNull();

    for (const topic of [
      "vault:changed",
      "vault:external-changed",
      "vault:structure-changed",
      "vault:links-changed",
      "vault:revalidated",
      "vault:indexing-complete",
    ]) {
      expect(events.get(topic)?.size ?? 0).toBe(1);
    }

    handle.destroy();
    for (const set of events.values()) {
      expect(set.size).toBe(0);
    }
  });

  it("clears a nonempty query on Escape and closes on the second Escape", async () => {
    const search = createSearchController();
    const { app } = makeApp(search);
    seedSearch(search);
    const handle = mountSearchModal({
      app,
      onOpen: vi.fn(),
      previewDeps,
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const input = document.querySelector<HTMLInputElement>(
      'input[aria-controls="search-result-list"]',
    )!;
    expect(document.activeElement).toBe(input);

    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    expect(search.getState().isSearchOpen).toBe(true);
    expect(search.getState().searchQuery).toBe("");
    expect(input.value).toBe("");

    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    expect(search.getState().isSearchOpen).toBe(false);
    handle.destroy();
  });

  it("mounts the native preview for a loaded markdown match", async () => {
    const search = createSearchController();
    const { app } = makeApp(search);
    seedSearch(search);
    search.setState({ previewText: "needle alpha\nsecond line" });
    const handle = mountSearchModal({
      app,
      onOpen: vi.fn(),
      previewDeps,
    });
    const previewRoot = document.querySelector(
      "[data-slot='dialog-content'] [data-note-preview='markdown']",
    );
    expect(previewRoot).not.toBeNull();
    expect(previewRoot?.querySelector(".cm-editor")).not.toBeNull();
    const previewHeader = document
      .querySelector("[aria-label='Search preview']")
      ?.previousElementSibling;
    expect(previewHeader?.classList.contains("border-b")).toBe(false);
    expect(previewHeader?.textContent).not.toContain("Line ");
    expect(document.body.textContent).not.toContain("match");
    const clearButton = document.querySelector(
      "[data-slot='dialog-content'] [data-slot='input-clear-button']",
    );
    const optionsGroup = document.querySelector(
      "[data-slot='dialog-content'] [aria-label='Search options']",
    );
    expect(clearButton).not.toBeNull();
    expect(optionsGroup).not.toBeNull();
    expect(
      optionsGroup!.compareDocumentPosition(clearButton!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const headerOuter = optionsGroup?.parentElement?.parentElement;
    expect(headerOuter?.classList.contains("border-b")).toBe(false);
    expect(document.body.textContent).not.toContain("Esc");
    expect(document.body.textContent).toContain("Alpha");
    handle.destroy();
  });

  it("frames image previews inside an inset artboard well", () => {
    const search = createSearchController();
    const { app } = makeApp(search);
    search.setState({
      isSearchOpen: true,
      searchQuery: "diagram",
      searchResults: [
        {
          path: "assets/diagram.png",
          title: "diagram.png",
          leafKind: null,
          score: 10,
          matches: [
            {
              lineNumber: 0,
              text: "diagram.png",
              highlights: [],
              contextBefore: [],
              contextAfter: [],
            },
          ],
        },
      ],
      searchTotalHits: 1,
      searchSelectedIndex: 0,
      isSearchLoading: false,
      searchError: null,
      previewPath: "assets/diagram.png",
      previewText: "",
      isPreviewLoading: false,
      previewError: null,
    });
    const handle = mountSearchModal({
      app,
      onOpen: vi.fn(),
      previewDeps,
      services: {
        resolveAsset: (path: string) =>
          path === "assets/diagram.png" ? "asset://diagram.png" : null,
      } as unknown as Parameters<typeof mountSearchModal>[0]["services"],
    });
    const wrap = document.querySelector<HTMLElement>(
      "[data-slot='dialog-content'] [data-note-preview='image']",
    );
    expect(wrap).not.toBeNull();
    expect(wrap?.classList.contains("p-4")).toBe(true);
    const frame = wrap?.firstElementChild;
    expect(frame?.classList.contains("rounded-[var(--sat-radius-md)]")).toBe(
      true,
    );
    expect(frame?.classList.contains("border-[var(--sat-layout-border)]")).toBe(
      true,
    );
    expect(frame?.classList.contains("bg-[var(--sat-surface-1)]")).toBe(true);
    expect(frame?.classList.contains("[&>img]:object-contain")).toBe(true);
    expect(frame?.querySelector("img")?.getAttribute("src")).toBe(
      "asset://diagram.png",
    );
    handle.destroy();
  });
});
