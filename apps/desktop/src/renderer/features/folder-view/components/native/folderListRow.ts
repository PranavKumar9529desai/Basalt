import { createIconSvg } from "@workspace/icons";
import { mountVanillaButton } from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";
import { resolveEntryMenuAnchor } from "./folderBodyTypes";
import type { FolderViewEntry } from "../../types";

function formatDate(ms: number | null): string {
  if (ms == null) return "—";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(
    new Date(ms),
  );
}

function formatSize(bytes: number | null): string {
  if (bytes == null) return "";
  if (bytes < 1024) return `${bytes} B`;
  return `${Math.round(bytes / 1024)} KB`;
}

export function metadataFor(entry: FolderViewEntry): string {
  if (entry.is_folder) {
    const count = entry.child_count ?? 0;
    return count === 1 ? "1 item" : `${count} items`;
  }
  if (entry.kind === "asset") {
    return entry.size_bytes != null ? formatSize(entry.size_bytes) : "Asset";
  }
  return formatDate(entry.modified_ms);
}

export interface ListRow {
  readonly rowEl: HTMLDivElement;
  readonly innerEl: HTMLDivElement;
  readonly surfaceBtn: ReturnType<typeof mountVanillaButton>;
  readonly iconWrap: HTMLSpanElement;
  readonly labelEl: HTMLSpanElement;
  readonly metaEl: HTMLSpanElement;
  readonly menuBtn: ReturnType<typeof mountVanillaButton>;
  readonly store: DisposableStore;
  entry?: FolderViewEntry;
  index: number;
}


export interface FolderListRowCallbacks {
  readonly resolveOpenIndex: (
    path: string,
    event?: MouseEvent,
  ) => number | undefined;
  readonly onOpenEntry: (
    entry: FolderViewEntry,
    event?: MouseEvent,
    index?: number,
  ) => void;
  readonly onOpenMenu: (entry: FolderViewEntry, anchor: HTMLElement) => void;
  readonly onPointerDown: (entry: FolderViewEntry, event: PointerEvent) => void;
}

export function createFolderListRow(
  itemIndex: number,
  callbacks: FolderListRowCallbacks,
): ListRow {

    const rowEl = document.createElement("div");
    rowEl.setAttribute("role", "option");
    rowEl.tabIndex = -1;
    rowEl.className =
      "group absolute left-0 top-0 w-full transition-colors";
    const innerEl = document.createElement("div");
    innerEl.className =
      "grid h-full w-full grid-cols-[minmax(0,1fr)_180px_28px] items-center border-b border-[var(--sat-layout-border)]/60 transition-colors hover:bg-[var(--sat-surface-3)]/70";
    rowEl.appendChild(innerEl);

    const surfaceBtn = mountVanillaButton({
      type: "button",
      className:
        "flex h-full min-w-0 items-center gap-2 justify-start rounded-none px-3 text-left font-normal hover:bg-transparent",
      attributes: { "data-card-surface": "true" },
      onClick: (event) => {
        const current = row.entry;
        if (!current) return;
        const mouse = event as MouseEvent | undefined;
        callbacks.onOpenEntry(
          current,
          mouse,
          callbacks.resolveOpenIndex(current.path, mouse) ?? row.index,
        );
      },
    });
    const iconWrap = document.createElement("span");
    iconWrap.className = "shrink-0 text-[var(--sat-text-muted)]";
    const labelEl = document.createElement("span");
    labelEl.className =
      "truncate sat-type-compact text-[var(--sat-text-primary)]";
    surfaceBtn.element.append(iconWrap, labelEl);

    const metaEl = document.createElement("span");
    metaEl.className =
      "truncate px-3 sat-type-compact tabular-nums text-[var(--sat-text-secondary)]";
    const actionWrap = document.createElement("div");
    actionWrap.className = "flex items-center justify-center";
    const menuBtn = mountVanillaButton({
      type: "button",
      ariaLabel: "Actions",
      attributes: { "data-entry-menu-trigger": "true" },
      className:
        "size-6 text-[var(--sat-text-muted)] opacity-0 transition-opacity hover:text-[var(--sat-text-primary)] group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100",
      onClick: (event) => {
        event?.stopPropagation();
        const current = row.entry;
        if (current) callbacks.onOpenMenu(current, menuBtn.element);
      },
    });
    const dots = createIconSvg("dots", { size: 14 });
    if (dots) menuBtn.element.appendChild(dots);
    actionWrap.appendChild(menuBtn.element);
    innerEl.append(surfaceBtn.element, metaEl, actionWrap);

    const store = new DisposableStore();
    const row: ListRow = {
      rowEl,
      innerEl,
      surfaceBtn,
      iconWrap,
      labelEl,
      metaEl,
      menuBtn,
      store,
      index: itemIndex,
    };
    store.addEventListener(surfaceBtn.element, "auxclick", (event) => {
      const mouse = event as MouseEvent;
      if (mouse.button !== 1) return;
      const current = row.entry;
      if (current) callbacks.onOpenEntry(current, mouse, row.index);
    });
    store.addEventListener(rowEl, "pointerdown", (event) => {
      const current = row.entry;
      if (current) callbacks.onPointerDown(current, event as PointerEvent);
    });
    store.addEventListener(rowEl, "contextmenu", (event) => {
      const current = row.entry;
      if (!current) return;
      event.preventDefault();
      event.stopPropagation();
      callbacks.onOpenMenu(current, resolveEntryMenuAnchor(rowEl));
    });
    store.add(() => surfaceBtn.destroy());
    store.add(() => menuBtn.destroy());
    return row;
}
