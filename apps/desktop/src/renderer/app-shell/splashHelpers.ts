import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  type VanillaButtonOptions,
  type VanillaControl,
} from "@workspace/ui/components/ui/vanilla-primitive";
import basaltMarkSvgRaw from "../assets/branding/basalt-mark.svg?raw";
import type { VaultRegistryEntry } from "../features/vault/types";

/**
 * Mount the true vector Basalt prism mark from `basalt-mark.svg` as an inline
 * SVG node so it inherits live `--sat-*` theme tokens across dark, OLED, and
 * light themes with zero raster downscaling.
 */
export function createBasaltBrandMark(size = 34): HTMLElement {
  const wrap = document.createElement("span");
  wrap.className = "inline-flex shrink-0 select-none text-[var(--sat-text-primary)]";
  wrap.style.width = `${size}px`;
  wrap.style.height = `${size}px`;
  if (typeof DOMParser === "function") {
    const parsed = new DOMParser().parseFromString(
      basaltMarkSvgRaw,
      "image/svg+xml",
    );
    const svg = parsed.documentElement;
    if (svg && svg.tagName.toLowerCase() === "svg") {
      svg.setAttribute("width", String(size));
      svg.setAttribute("height", String(size));
      wrap.appendChild(document.importNode(svg, true));
    }
  }
  return wrap;
}

export function isMacPlatform(): boolean {
  if (typeof navigator !== "undefined") {
    return /Mac|iPhone|iPad|iPod/i.test(
      navigator.platform || navigator.userAgent,
    );
  }
  return false;
}

export function shortcutBadge(key: string): string {
  return isMacPlatform() ? `⌘${key}` : `Ctrl+${key}`;
}

export function createKbd(text: string): HTMLElement {
  const kbd = document.createElement("kbd");
  kbd.className =
    "shrink-0 rounded-[4px] border border-[var(--sat-layout-border-subtle)] bg-transparent px-1.5 py-0.5 font-mono sat-type-label text-[var(--sat-text-faint)]";
  kbd.textContent = text;
  return kbd;
}

export function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest(".cm-editor"));
}

export function resolveDroppedFilePath(file: File): string | null {
  try {
    const pathFromBridge =
      typeof window !== "undefined"
        ? window.basalt?.getPathForFile?.(file)
        : undefined;
    if (pathFromBridge && pathFromBridge.trim()) return pathFromBridge;
  } catch {
    /* ignore bridge errors and fall back */
  }
  const legacyPath = (file as File & { path?: string }).path;
  return typeof legacyPath === "string" && legacyPath.trim() ? legacyPath : null;
}

export function isDroppedDirectory(
  item: DataTransferItem | undefined,
  file: File,
): boolean {
  if (item && typeof item.webkitGetAsEntry === "function") {
    const entry = item.webkitGetAsEntry();
    if (entry) return entry.isDirectory;
  }
  return file.type === "" && !file.name.includes(".");
}

export function createSplashActionButton(params: {
  iconName: "folder" | "plus";
  iconWrapClass: string;
  title: string;
  subtitle: string;
  shortcut: string;
  disabled: boolean;
  primary?: boolean;
  onClick: () => void;
}): VanillaControl<VanillaButtonOptions> {
  const surfaceClass = params.primary
    ? "border-[var(--sat-layout-border-subtle)] bg-[var(--sat-wash-hover)] hover:border-[var(--sat-layout-border)] hover:bg-[var(--sat-wash-active)]"
    : "border-transparent bg-transparent hover:bg-[var(--sat-wash-hover)]";
  const btn = mountVanillaButton({
    type: "button",
    ariaLabel: params.title,
    disabled: params.disabled,
    className: `group -mx-2 flex h-auto w-[calc(100%+1rem)] items-center gap-3 rounded-[6px] border px-2 py-2 text-left whitespace-normal transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--sat-control-focus-ring)] disabled:pointer-events-none disabled:opacity-45 cursor-pointer ${surfaceClass}`,
    onClick: params.onClick,
  });

  const iconWrap = document.createElement("span");
  iconWrap.className = params.iconWrapClass;
  const leadIcon = createIconSvg(params.iconName, { size: 16, stroke: 1.75 });
  if (leadIcon) {
    leadIcon.setAttribute("aria-hidden", "true");
    iconWrap.appendChild(leadIcon);
  }

  const textWrap = document.createElement("span");
  textWrap.className = "min-w-0 flex-1";
  const titleEl = document.createElement("span");
  titleEl.className =
    "block sat-type-body font-medium text-[var(--sat-text-primary)]";
  titleEl.textContent = params.title;
  const subtitleEl = document.createElement("span");
  subtitleEl.className = "block sat-type-compact text-[var(--sat-text-muted)]";
  subtitleEl.textContent = params.subtitle;
  textWrap.append(titleEl, subtitleEl);

  btn.element.append(iconWrap, textWrap, createKbd(params.shortcut));
  return btn;
}

export function renderRecentVaultRows(params: {
  container: HTMLElement;
  sectionEl: HTMLElement;
  vaults: readonly VaultRegistryEntry[];
  isIndexing: boolean;
  controlsOut: Array<{ destroy(): void }>;
  onOpenRecentVault?: (path: string) => void;
  onRemoveRecentVault?: (id: string) => void;
}): void {
  while (params.controlsOut.length > 0) params.controlsOut.pop()?.destroy();
  params.container.replaceChildren();
  const hasRecent = params.vaults.length > 0;
  params.sectionEl.classList.toggle("hidden", !hasRecent);
  params.sectionEl.classList.toggle("flex", hasRecent);
  if (!hasRecent) return;

  params.vaults.forEach((vault, index) => {
    const row = document.createElement("div");
    row.setAttribute("data-recent-vault-row", vault.path);
    row.className =
      "group relative -mx-2 flex w-[calc(100%+1rem)] items-center gap-1 rounded-[6px] transition-colors hover:bg-[var(--sat-wash-hover)]";

    const openRecentBtn = mountVanillaButton({
      type: "button",
      ariaLabel: `Open recent vault ${vault.name}`,
      disabled: params.isIndexing,
      className:
        "flex h-auto min-w-0 flex-1 items-center gap-2.5 rounded-[6px] px-2 py-1.5 text-left whitespace-normal hover:bg-transparent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--sat-control-focus-ring)] disabled:pointer-events-none disabled:opacity-45 cursor-pointer",
      onClick: () => params.onOpenRecentVault?.(vault.path),
    });
    const textWrap = document.createElement("span");
    textWrap.className = "min-w-0 flex-1";
    const nameEl = document.createElement("span");
    nameEl.className =
      "block truncate sat-type-compact font-medium text-[var(--sat-text-primary)]";
    nameEl.textContent = vault.name;
    const pathEl = document.createElement("span");
    pathEl.className =
      "block truncate font-mono sat-type-label text-[var(--sat-text-muted)]";
    pathEl.textContent = vault.path;
    textWrap.append(nameEl, pathEl);
    openRecentBtn.element.appendChild(textWrap);
    if (index < 5) {
      openRecentBtn.element.appendChild(createKbd(shortcutBadge(String(index + 1))));
    }
    params.controlsOut.push(openRecentBtn);
    row.appendChild(openRecentBtn.element);

    if (params.onRemoveRecentVault) {
      const removeBtn = mountVanillaButton({
        type: "button",
        ariaLabel: `Remove ${vault.name} from recent`,
        disabled: params.isIndexing,
        className:
          "mr-1.5 inline-flex size-6 shrink-0 items-center justify-center rounded-[var(--sat-radius-sm)] text-[var(--sat-text-muted)] opacity-0 transition-opacity hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] focus-visible:opacity-100 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--sat-control-focus-ring)] group-hover:opacity-100 cursor-pointer",
        onClick: () => params.onRemoveRecentVault?.(vault.id),
      });
      const xIcon = createIconSvg("x", { size: 13 });
      if (xIcon) {
        xIcon.setAttribute("aria-hidden", "true");
        removeBtn.element.appendChild(xIcon);
      }
      params.controlsOut.push(removeBtn);
      row.appendChild(removeBtn.element);
    }

    params.container.appendChild(row);
  });
}
