/**
 * Native structural settings primitives (ADR-0151): the Obsidian two-column
 * row (name + description left, control right) and the grouped card shared by
 * declarative specs and plugin-manager sections.
 */
import { cn } from "@workspace/ui/lib/utils";

export function nextSettingNameId(prefix = "setting-name"): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createScopeBadge(scope: "app" | "vault"): HTMLSpanElement {
  const badge = document.createElement("span");
  badge.className =
    "shrink-0 select-none rounded-[var(--sat-radius-sm)] bg-[var(--sat-surface-3)] px-1.5 py-0.5 sat-type-label text-[var(--sat-text-secondary)]";
  badge.textContent = scope === "vault" ? "This vault" : "App-wide";
  return badge;
}

export interface NativeSettingRowOptions {
  name: string;
  description?: string;
  descriptionContent?: Node;
  scope?: "app" | "vault";
  className?: string;
}

export interface NativeSettingRowHandle {
  readonly element: HTMLDivElement;
  readonly nameId: string;
  readonly nameEl: HTMLSpanElement;
  readonly descriptionEl: HTMLDivElement | null;
  readonly controlWrap: HTMLDivElement;
}

export function createNativeSettingRow(
  options: NativeSettingRowOptions,
): NativeSettingRowHandle {
  const nameId = nextSettingNameId();
  const row = document.createElement("div");
  row.className = cn(
    "flex flex-wrap items-start justify-between gap-x-4 gap-y-2 rounded-[var(--sat-radius-lg)] bg-[var(--sat-surface-2)] px-4 py-4",
    options.className,
  );

  const info = document.createElement("div");
  info.className = "flex flex-col flex-1 min-w-[220px] pr-4";

  const nameEl = document.createElement("span");
  nameEl.id = nameId;
  nameEl.className =
    "sat-type-body font-normal text-[var(--sat-text-primary)] select-none";
  nameEl.textContent = options.name;
  info.appendChild(nameEl);

  let descriptionEl: HTMLDivElement | null = null;
  if (options.descriptionContent || options.description) {
    descriptionEl = document.createElement("div");
    descriptionEl.className =
      "sat-type-compact text-[var(--sat-text-muted)] mt-0.5 leading-relaxed";
    if (options.descriptionContent) {
      descriptionEl.appendChild(options.descriptionContent);
    } else {
      descriptionEl.textContent = options.description ?? "";
    }
    info.appendChild(descriptionEl);
  }

  const controlWrap = document.createElement("div");
  controlWrap.className =
    "flex items-center justify-end shrink-0 gap-2 min-w-0";
  if (options.scope) controlWrap.appendChild(createScopeBadge(options.scope));

  row.append(info, controlWrap);
  return { element: row, nameId, nameEl, descriptionEl, controlWrap };
}

export interface NativeSettingGroupOptions {
  heading?: string;
  description?: string;
}

export interface NativeSettingGroupHandle {
  readonly element: HTMLDivElement;
  readonly listEl: HTMLDivElement;
}

export function createNativeSettingGroup(
  options: NativeSettingGroupOptions = {},
): NativeSettingGroupHandle {
  const group = document.createElement("div");
  if (options.heading) {
    const header = document.createElement("div");
    header.className = "mb-3";
    const h3 = document.createElement("h3");
    h3.className = "sat-type-title font-semibold text-[var(--sat-text-primary)]";
    h3.textContent = options.heading;
    header.appendChild(h3);
    if (options.description) {
      const desc = document.createElement("p");
      desc.className =
        "sat-type-compact text-[var(--sat-text-muted)] mt-0.5 leading-relaxed";
      desc.textContent = options.description;
      header.appendChild(desc);
    }
    group.appendChild(header);
  }
  const listEl = document.createElement("div");
  listEl.className = "space-y-2";
  group.appendChild(listEl);
  return { element: group, listEl };
}
