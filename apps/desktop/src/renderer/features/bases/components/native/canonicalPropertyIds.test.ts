// @vitest-environment jsdom
/**
 * Bases canonical property ids on the TS surface: `file.file` (and peers)
 * flow through order / sort / groupBy display and config patches without
 * being rewritten to the legacy `file` alias.
 */
import { signal } from "@workspace/utils/pure";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { BaseResult, ExtendedBaseConfigPatch } from "../../types";
import type { BaseSort } from "../ListBody.helpers";
import { mountGroupPopover, mountSortPopover } from "./sortGroupPopover";
import { mountPropertiesPicker } from "./propertiesPicker";

const BASE_RESULT: BaseResult = {
  view: "Table",
  view_type: "table",
  view_data: {},
  source: "files",
  identity_property: "file.name",
  base_backlinks: 0,
  available: 0,
  page: 0,
  page_size: 100,
  has_more: false,
  views: ["Table"],
  columns: [
    { id: "file.file", name: "File", kind: "link", editable: false },
    { id: "status", name: "Status", kind: "text", editable: true },
  ],
  properties: [
    {
      id: "file.name",
      label: "Name",
      kind: "text",
      group: "file",
      icon: "file-text",
      editable: false,
      identity: true,
      origin: "builtin",
    },
    {
      id: "file.file",
      label: "File",
      kind: "link",
      group: "file",
      icon: "link",
      editable: false,
      identity: false,
      origin: "builtin",
    },
    {
      id: "status",
      label: "Status",
      kind: "text",
      group: "frontmatter",
      icon: "tag",
      editable: true,
      identity: false,
      origin: "frontmatter",
    },
    {
      id: "area",
      label: "Area",
      kind: "text",
      group: "frontmatter",
      icon: "tag",
      editable: true,
      identity: false,
      origin: "frontmatter",
    },
  ],
  rows: [],
  total: 0,
  shown: 0,
  truncated: false,
  errors: [],
  groups: [],
  summaries: {},
  view_state: {
    filters: null,
    sort: [
      { property: "file.file", direction: "asc" },
      { property: "status", direction: "desc" },
    ],
    group_by: { property: "file.file", direction: "asc" },
    order: ["file.file", "status"],
    limit: 100,
  },
  global_filters: null,
};

const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

describe("Bases canonical property ids across order, sort, and groupBy", () => {
  beforeAll(() => {
    if (typeof Element.prototype.getAnimations !== "function") {
      Element.prototype.getAnimations = () => [];
    }
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("keeps file.file in properties picker order patches", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const resultSig = signal<BaseResult | null>(BASE_RESULT);
    const patches: ExtendedBaseConfigPatch[] = [];
    const handle = mountPropertiesPicker({
      result: resultSig,
      patch: async (change) => {
        patches.push(change);
      },
      onNotice: vi.fn(),
      container,
    });
    container.appendChild(handle.element);
    handle.element.click();
    await flush();

    const content = document.querySelector<HTMLElement>(
      "[data-bases-properties-picker]",
    )!;
    expect(content).not.toBeNull();
    const labels = () =>
      [...content.querySelectorAll<HTMLButtonElement>('[role="option"]')].map(
        (option) => option.textContent?.trim(),
      );
    const option = (label: string) =>
      [...content.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(
        (row) => row.textContent?.trim() === label,
      );
    expect(labels()).toEqual(["File", "Status", "Area", "Name"]);
    expect(option("File")?.getAttribute("aria-checked")).toBe("true");

    // Adding a property appends after the canonical `file.file` entry.
    option("Area")!.click();
    expect(patches.at(-1)).toEqual({
      order: ["file.file", "status", "area"],
    });
    resultSig.set({
      ...BASE_RESULT,
      view_state: {
        ...BASE_RESULT.view_state,
        order: ["file.file", "status", "area"],
      },
    });
    await flush();

    // Removing the canonical `file.file` column sends its exact id removed.
    option("File")!.click();
    expect(patches.at(-1)).toEqual({
      order: ["status", "area"],
    });
    handle.destroy();
    expect(handle.element.isConnected).toBe(false);
  });

  it("keeps file.file in sort direction/removal patches", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const resultSig = signal<BaseResult | null>(BASE_RESULT);
    const sortSig = signal<BaseSort[]>([
      { property: "file.file", direction: "asc" },
      { property: "status", direction: "desc" },
    ]);
    const patches: ExtendedBaseConfigPatch[] = [];
    const handle = mountSortPopover({
      result: resultSig,
      activeSort: sortSig,
      patch: async (change) => {
        patches.push(change);
      },
      onNotice: vi.fn(),
      container,
    });
    container.appendChild(handle.element);
    handle.setOpen(true);
    await flush();

    const content = document.querySelector<HTMLElement>(
      "[data-bases-sort-popover]",
    )!;
    expect(content).not.toBeNull();
    // Active sort rows render the human label from the canonical id.
    expect(content.textContent).toContain("File");
    expect(content.textContent).toContain("Status");
    // The picker list excludes the builtin file.file option; only the active
    // sort row carries it.
    expect(
      [...content.querySelectorAll<HTMLButtonElement>('[role="option"]')]
        .map((option) => option.textContent?.trim()),
    ).not.toContain("File");

    const pill = content.querySelector<HTMLButtonElement>(
      'button[data-sort-direction="file.file"]',
    )!;
    expect(pill).not.toBeNull();
    expect(pill.getAttribute("aria-label")).toBe(
      "Toggle sort direction for file.file (currently ascending)",
    );
    pill.click();
    expect(patches.at(-1)).toEqual({
      sort: [
        { property: "file.file", direction: "desc" },
        { property: "status", direction: "desc" },
      ],
    });
    sortSig.set([
      { property: "file.file", direction: "desc" },
      { property: "status", direction: "desc" },
    ]);
    await flush();

    const remove = content.querySelector<HTMLButtonElement>(
      'button[aria-label="Remove sort File"]',
    )!;
    expect(remove).not.toBeNull();
    remove.click();
    expect(patches.at(-1)).toEqual({
      sort: [{ property: "status", direction: "desc" }],
    });
    handle.destroy();
    expect(handle.element.isConnected).toBe(false);
  });

  it("keeps file.file in groupBy direction/removal patches", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const resultSig = signal<BaseResult | null>(BASE_RESULT);
    const patches: ExtendedBaseConfigPatch[] = [];
    const handle = mountGroupPopover({
      result: resultSig,
      patch: async (change) => {
        patches.push(change);
      },
      onNotice: vi.fn(),
      container,
    });
    container.appendChild(handle.element);
    handle.setOpen(true);
    await flush();

    const content = document.querySelector<HTMLElement>(
      "[data-bases-group-popover]",
    )!;
    expect(content).not.toBeNull();
    const propertyBtn = content.querySelector<HTMLButtonElement>(
      "button[data-bases-group-property]",
    )!;
    expect(propertyBtn.textContent?.trim()).toBe("File");

    const directionBtn = content.querySelector<HTMLButtonElement>(
      "button[data-bases-group-direction]",
    )!;
    expect(directionBtn.disabled).toBe(false);
    directionBtn.click();
    expect(patches.at(-1)).toEqual({
      group_by: { property: "file.file", direction: "desc" },
    });

    const removeBtn = content.querySelector<HTMLButtonElement>(
      "button[data-bases-group-remove]",
    )!;
    expect(removeBtn.disabled).toBe(false);
    removeBtn.click();
    expect(patches.at(-1)).toEqual({ group_by: null });
    handle.destroy();
    expect(handle.element.isConnected).toBe(false);
  });
});
