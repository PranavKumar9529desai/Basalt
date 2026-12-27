/**
 * Native imperative DOM Welcome Splash view (Spec #682).
 * Unified single `--sat-surface-1` canvas with adaptive left launcher,
 * conditional Recent vaults, Obsidian import toggle, searchable Choose theme
 * picker, whole-window drag-and-drop, and lazy scaled live CodeMirror preview.
 */
import type { ThemeId } from "@workspace/theme/manifest";
import { defaultThemeId } from "@workspace/theme/manifest";
import basaltMarkUrl from "../assets/branding/basalt-mark.svg";
import { mountVanillaCheckbox } from "@workspace/ui/components/ui/vanilla-primitive";
import type { VaultRegistryEntry } from "../features/vault/types";
import {
  createSplashActionButton,
  isDroppedDirectory,
  isEditableEventTarget,
  renderRecentVaultRows,
  resolveDroppedFilePath,
  shortcutBadge,
} from "./splashHelpers";
import {
  mountSplashThemePicker,
  type SplashThemePickerHandle,
} from "./splashThemePicker";
import type { SplashWorkspacePreviewHandle } from "./splashWorkspacePreview";

export interface SplashUpdatePayload {
  isIndexing?: boolean;
  status?: string | null;
  recentVaults?: readonly VaultRegistryEntry[];
  importObsidian?: boolean;
  committedThemeId?: ThemeId;
}

export interface VaultSplashHandle {
  readonly element: HTMLDivElement;
  update(next: SplashUpdatePayload): void;
  destroy(): void;
}

export interface NativeVaultSplashOptions {
  readonly isIndexing: boolean;
  readonly status: string | null;
  readonly recentVaults?: readonly VaultRegistryEntry[];
  readonly importObsidian?: boolean;
  readonly committedThemeId?: ThemeId;
  readonly onOpenVault: () => void;
  readonly onCreateVault: () => void;
  readonly onOpenRecentVault?: (path: string) => void;
  readonly onRemoveRecentVault?: (id: string) => void;
  readonly onDropVaultPath?: (path: string) => void;
  readonly onDropError?: (message: string) => void;
  readonly onImportObsidianChange?: (enabled: boolean) => void;
  readonly onCommitTheme?: (themeId: ThemeId) => void;
  readonly onPreviewTheme?: (themeId: ThemeId) => void;
  readonly loadPreview?: (stageEl: HTMLElement) => Promise<SplashWorkspacePreviewHandle | null>;
  readonly versionLabel?: string;
}

export function mountNativeVaultSplash(
  options: NativeVaultSplashOptions,
): VaultSplashHandle {
  let isIndexing = options.isIndexing;
  let status = options.status;
  let recentVaults: VaultRegistryEntry[] = [...(options.recentVaults ?? [])];
  let importObsidian = options.importObsidian ?? true;
  let committedThemeId: ThemeId = options.committedThemeId ?? defaultThemeId;
  let destroyed = false;
  let dragDepth = 0;
  let previewHandle: SplashWorkspacePreviewHandle | null = null;
  const recentRowControls: Array<{ destroy(): void }> = [];

  const root = document.createElement("div");
  root.setAttribute("data-basalt-vault-splash", "");
  root.className =
    "relative flex h-full min-h-screen w-full flex-1 overflow-hidden bg-[var(--sat-surface-1)] text-[var(--sat-text-primary)] select-none";

  const dropOverlay = document.createElement("div");
  dropOverlay.setAttribute("aria-hidden", "true");
  dropOverlay.setAttribute("data-splash-drop-overlay", "");
  dropOverlay.className =
    "pointer-events-none absolute inset-4 z-50 hidden items-center justify-center rounded-[var(--sat-radius-xl)] border-2 border-dashed border-[var(--sat-accent-primary)] bg-[color-mix(in_oklch,var(--sat-surface-1)_88%,transparent)]";
  const dropPill = document.createElement("div");
  dropPill.className =
    "rounded-full border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-4 py-2 sat-type-body font-medium text-[var(--sat-text-primary)] shadow-[var(--sat-shadow-md)]";
  dropPill.textContent = "Drop folder to open as vault";
  dropOverlay.appendChild(dropPill);

  const layout = document.createElement("div");
  layout.className =
    "relative z-10 flex h-full w-full items-stretch justify-center min-[860px]:justify-start";

  const leftCol = document.createElement("div");
  leftCol.setAttribute("data-splash-launcher", "");
  leftCol.className =
    "flex h-full max-h-full w-full max-w-[384px] shrink-0 flex-col justify-between overflow-y-auto px-8 py-10 min-[860px]:w-[420px] min-[860px]:max-w-[420px] min-[860px]:px-12";

  const mainGroup = document.createElement("div");
  mainGroup.className = "my-auto flex flex-col py-6";

  const header = document.createElement("div");
  header.className = "mb-8 flex items-center gap-3.5";
  const markBadge = document.createElement("span");
  markBadge.className =
    "grid size-9 shrink-0 place-items-center rounded-[8px] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] shadow-xs";
  const markImg = document.createElement("img");
  markImg.src = basaltMarkUrl;
  markImg.width = 22;
  markImg.height = 22;
  markImg.alt = "Basalt";
  markImg.draggable = false;
  markImg.className = "size-[22px] shrink-0 select-none";
  markBadge.appendChild(markImg);
  const headerText = document.createElement("div");
  headerText.className = "min-w-0";
  const wordmarkEl = document.createElement("h1");
  wordmarkEl.className =
    "sat-type-title font-semibold tracking-[-0.02em] text-[var(--sat-text-primary)] leading-snug";
  wordmarkEl.textContent = "Basalt";
  const subtitleEl = document.createElement("p");
  subtitleEl.className = "sat-type-compact text-[var(--sat-text-muted)]";
  subtitleEl.textContent = "Local Markdown workspace";
  headerText.append(wordmarkEl, subtitleEl);
  header.append(markBadge, headerText);

  const recentSection = document.createElement("section");
  recentSection.setAttribute("data-splash-recent", "");
  recentSection.setAttribute("aria-label", "Recent vaults");
  recentSection.className = "mb-5 hidden flex-col gap-1.5";
  const recentHeading = document.createElement("h2");
  recentHeading.className =
    "sat-type-label font-medium uppercase tracking-wider text-[var(--sat-text-muted)]";
  recentHeading.textContent = "Recent";
  const recentList = document.createElement("div");
  recentList.className = "flex flex-col gap-1";
  recentSection.append(recentHeading, recentList);

  const syncRecent = () =>
    renderRecentVaultRows({
      container: recentList,
      sectionEl: recentSection,
      vaults: recentVaults,
      isIndexing,
      controlsOut: recentRowControls,
      onOpenRecentVault: options.onOpenRecentVault,
      onRemoveRecentVault: options.onRemoveRecentVault,
    });
  syncRecent();

  const actionsWrap = document.createElement("div");
  actionsWrap.className = "flex flex-col gap-1.5";
  const openBtn = createSplashActionButton({
    iconName: "folder",
    iconWrapClass:
      "grid size-7 shrink-0 place-items-center rounded-[4px] text-[var(--sat-text-primary)]",
    title: "Open Vault",
    subtitle: "Folder or Obsidian vault",
    shortcut: shortcutBadge("O"),
    disabled: isIndexing,
    primary: true,
    onClick: options.onOpenVault,
  });
  const createBtn = createSplashActionButton({
    iconName: "plus",
    iconWrapClass:
      "grid size-7 shrink-0 place-items-center rounded-[4px] text-[var(--sat-text-secondary)] group-hover:text-[var(--sat-text-primary)]",
    title: "Create New Vault",
    subtitle: "Start a fresh local folder",
    shortcut: shortcutBadge("N"),
    disabled: isIndexing,
    onClick: options.onCreateVault,
  });
  actionsWrap.append(openBtn.element, createBtn.element);

  const importRow = document.createElement("label");
  importRow.setAttribute("data-splash-obsidian-import", "");
  importRow.className = "mt-4 flex cursor-pointer items-start gap-2.5";
  const importCheckbox = mountVanillaCheckbox({
    checked: importObsidian,
    disabled: isIndexing,
    ariaLabel: "Import Obsidian settings & bookmarks if detected",
    className:
      "mt-0.5 h-[15px] w-[15px] shrink-0 rounded-[4px] border border-[var(--sat-layout-border)] bg-transparent transition-colors data-[checked]:border-[var(--sat-text-secondary)] data-[checked]:bg-[var(--sat-text-primary)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--sat-control-focus-ring)] disabled:cursor-not-allowed disabled:opacity-50",
    onCheckedChange: (checked) => {
      importObsidian = checked === true;
      options.onImportObsidianChange?.(importObsidian);
    },
  });
  const importText = document.createElement("span");
  importText.className = "min-w-0 flex-1";
  const importTitle = document.createElement("span");
  importTitle.className = "block sat-type-compact text-[var(--sat-text-secondary)]";
  importTitle.textContent = "Import Obsidian settings & bookmarks if detected";
  const importNote = document.createElement("span");
  importNote.className = "block sat-type-label text-[var(--sat-text-muted)]";
  importNote.textContent = "Read-only — .obsidian is never modified";
  importText.append(importTitle, importNote);
  importRow.append(importCheckbox.element, importText);

  const divider = document.createElement("div");
  divider.className = "my-5 h-px w-full bg-[var(--sat-layout-divider)]";

  const themePicker: SplashThemePickerHandle = mountSplashThemePicker({
    committedThemeId,
    onCommitTheme: (id) => {
      committedThemeId = id;
      options.onCommitTheme?.(id);
    },
    onPreviewTheme: options.onPreviewTheme,
  });

  const statusSlot = document.createElement("div");
  statusSlot.setAttribute("data-splash-status", "");
  statusSlot.className = "mt-3 min-h-[22px] flex items-center";

  const renderStatus = () => {
    statusSlot.replaceChildren();
    if (isIndexing) {
      const pill = document.createElement("div");
      pill.className =
        "flex items-center gap-2 rounded-full border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-3 py-1 text-[var(--sat-text-secondary)]";
      const spinner = document.createElement("span");
      spinner.setAttribute("aria-hidden", "true");
      spinner.className =
        "inline-block size-3.5 rounded-full border-2 border-[var(--sat-text-faint)] border-t-[var(--sat-accent-primary)] animate-spin";
      const label = document.createElement("span");
      label.className = "font-mono sat-type-label";
      label.textContent = status ?? "Indexing vault…";
      pill.append(spinner, label);
      statusSlot.appendChild(pill);
    } else if (status) {
      const err = document.createElement("p");
      err.setAttribute("role", "alert");
      err.className = "sat-type-compact text-[var(--sat-state-danger)]";
      err.textContent = status;
      statusSlot.appendChild(err);
    }
  };
  renderStatus();

  const footer = document.createElement("footer");
  footer.className =
    "flex shrink-0 items-center gap-2 pt-4 sat-type-label text-[var(--sat-text-faint)]";
  const versionSpan = document.createElement("span");
  versionSpan.className = "font-mono";
  versionSpan.textContent = options.versionLabel ?? "v0.9.0";
  const sep = document.createElement("span");
  sep.setAttribute("aria-hidden", "true");
  sep.textContent = "·";
  const dropHint = document.createElement("span");
  dropHint.textContent = "Drop a folder anywhere";
  footer.append(versionSpan, sep, dropHint);

  mainGroup.append(
    header,
    recentSection,
    actionsWrap,
    importRow,
    divider,
    themePicker.element,
    statusSlot,
  );
  leftCol.append(mainGroup, footer);

  const previewStage = document.createElement("div");
  previewStage.setAttribute("data-splash-preview-stage", "");
  previewStage.className =
    "hidden h-full min-h-[360px] min-w-0 flex-1 items-end justify-end pt-12 min-[860px]:flex";

  layout.append(leftCol, previewStage);
  root.append(layout, dropOverlay);

  const handleKeydown = (e: KeyboardEvent) => {
    if (destroyed || isIndexing || e.defaultPrevented || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
    if (themePicker.isOpen() || isEditableEventTarget(e.target)) return;
    if (document.querySelector('[role="dialog"]')) return;
    const lower = e.key.toLowerCase();
    if (lower === "o") {
      e.preventDefault();
      options.onOpenVault();
    } else if (lower === "n") {
      e.preventDefault();
      options.onCreateVault();
    } else if (/^[1-5]$/.test(e.key)) {
      const entry = recentVaults[Number(e.key) - 1];
      if (!entry || !options.onOpenRecentVault) return;
      e.preventDefault();
      options.onOpenRecentVault(entry.path);
    }
  };
  window.addEventListener("keydown", handleKeydown);

  const setDropOverlayVisible = (visible: boolean) => {
    dropOverlay.classList.toggle("hidden", !visible);
    dropOverlay.classList.toggle("flex", visible);
  };
  const handleDragEnter = (e: DragEvent) => {
    if (destroyed || isIndexing || !e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    dragDepth += 1;
    setDropOverlayVisible(true);
  };
  const handleDragOver = (e: DragEvent) => {
    if (destroyed || isIndexing || !e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
  };
  const handleDragLeave = (e: DragEvent) => {
    if (destroyed || !e.dataTransfer?.types?.includes("Files")) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) setDropOverlayVisible(false);
  };
  const handleDrop = (e: DragEvent) => {
    if (destroyed) return;
    dragDepth = 0;
    setDropOverlayVisible(false);
    if (isIndexing) return;
    e.preventDefault();
    const files = e.dataTransfer?.files;
    if (!files || files.length === 0) return;
    const reportDropError = (message: string) => {
      status = message;
      renderStatus();
      options.onDropError?.(message);
    };
    if (files.length > 1) {
      reportDropError("Please drop a single folder to open as a vault.");
      return;
    }
    const file = files[0]!;
    if (!isDroppedDirectory(e.dataTransfer?.items?.[0], file)) {
      reportDropError("Only a folder can be opened as a vault.");
      return;
    }
    const resolvedPath = resolveDroppedFilePath(file);
    if (!resolvedPath) {
      reportDropError("Could not read folder path. Use Open Vault instead.");
      return;
    }
    status = null;
    renderStatus();
    if (options.onDropVaultPath) options.onDropVaultPath(resolvedPath);
    else options.onOpenRecentVault?.(resolvedPath);
  };

  root.addEventListener("dragenter", handleDragEnter);
  root.addEventListener("dragover", handleDragOver);
  root.addEventListener("dragleave", handleDragLeave);
  root.addEventListener("drop", handleDrop);

  const reducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const mountPreviewAsync = () => {
    if (destroyed) return;
    const loader =
      options.loadPreview ??
      (async (stageEl: HTMLElement) => {
        const mod = await import("./splashWorkspacePreview");
        if (destroyed) return null;
        return mod.mountSplashWorkspacePreview({
          stageEl,
          onHiddenChange: (isHidden) => {
            previewStage.style.display = isHidden ? "none" : "";
            layout.classList.toggle("min-[860px]:justify-start", !isHidden);
          },
        });
      });
    void loader(previewStage)
      .then((handle) => {
        if (!handle) return;
        if (destroyed) {
          handle.destroy();
          return;
        }
        previewHandle = handle;
        const canAnimate = !reducedMotion && typeof requestAnimationFrame === "function";
        if (canAnimate) {
          handle.element.style.opacity = "0";
          handle.element.style.transition = "opacity 220ms ease-out";
        }
        previewStage.appendChild(handle.element);
        if (canAnimate) {
          requestAnimationFrame(() => {
            if (!destroyed) handle.element.style.opacity = "1";
          });
        }
      })
      .catch((err) => {
        if (!destroyed) console.warn("[VaultSplash] Preview failed to load:", err);
      });
  };
  const rafId =
    typeof requestAnimationFrame === "function"
      ? requestAnimationFrame(mountPreviewAsync)
      : 0;
  if (!rafId && options.loadPreview) mountPreviewAsync();

  return {
    element: root,
    update(next) {
      if (next.isIndexing !== undefined) isIndexing = next.isIndexing;
      if (next.status !== undefined) status = next.status;
      if (next.recentVaults !== undefined) {
        recentVaults = [...next.recentVaults];
        syncRecent();
      }
      if (next.importObsidian !== undefined) {
        importObsidian = next.importObsidian;
        importCheckbox.update({ checked: importObsidian });
      }
      if (next.committedThemeId !== undefined) {
        committedThemeId = next.committedThemeId;
        themePicker.update({ committedThemeId });
      }
      openBtn.update({ disabled: isIndexing });
      createBtn.update({ disabled: isIndexing });
      importCheckbox.update({ disabled: isIndexing });
      if (next.recentVaults === undefined && next.isIndexing !== undefined) {
        syncRecent();
      }
      renderStatus();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (rafId && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(rafId);
      }
      window.removeEventListener("keydown", handleKeydown);
      root.removeEventListener("dragenter", handleDragEnter);
      root.removeEventListener("dragover", handleDragOver);
      root.removeEventListener("dragleave", handleDragLeave);
      root.removeEventListener("drop", handleDrop);
      previewHandle?.destroy();
      previewHandle = null;
      while (recentRowControls.length > 0) recentRowControls.pop()?.destroy();
      themePicker.destroy();
      importCheckbox.destroy();
      openBtn.destroy();
      createBtn.destroy();
      root.remove();
    },
  };
}
