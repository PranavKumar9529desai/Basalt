import { createIconSvg } from "@workspace/icons";
import { themes, type ThemeId, type ThemeMeta } from "@workspace/theme/manifest";
import { applyThemeAttributes } from "@workspace/ui/lib/theme";
import {
  mountVanillaInput,
  mountVanillaPopover,
} from "@workspace/ui/components/ui/vanilla-primitive";

export interface SplashThemePickerOptions {
  readonly committedThemeId: ThemeId;
  readonly onCommitTheme: (themeId: ThemeId) => void;
  /** Optional contrast-level reapplier so previewing a theme matches host theme sync. */
  readonly onPreviewTheme?: (themeId: ThemeId) => void;
}

export interface SplashThemePickerHandle {
  readonly element: HTMLDivElement;
  update(next: { committedThemeId: ThemeId }): void;
  isOpen(): boolean;
  destroy(): void;
}

/**
 * Derive a 3-tone OKLCH palette tuple (surface-2, surface-1, accent) directly
 * from a theme's manifest seed so pills work in every theme without hex literals.
 */
function themeSwatchColors(meta: ThemeMeta): [string, string, string] {
  const seed = meta.seed;
  if (!seed) {
    return meta.mode === "dark"
      ? ["var(--sat-surface-2)", "var(--sat-surface-1)", "var(--sat-accent-primary)"]
      : ["var(--sat-surface-2)", "var(--sat-surface-1)", "var(--sat-accent-primary)"];
  }
  const sHue = seed.surfaceHue ?? seed.hue;
  const sChroma = seed.surfaceChroma ?? 0.005;
  if (meta.mode === "dark") {
    const surface2 =
      seed.surfaceProfile === "oled"
        ? `oklch(0.06 ${sChroma} ${sHue})`
        : `oklch(0.15 ${sChroma} ${sHue})`;
    const surface1 =
      seed.surfaceProfile === "oled"
        ? `oklch(0.12 ${sChroma} ${sHue})`
        : `oklch(0.21 ${sChroma} ${sHue})`;
    const accent = `oklch(0.68 ${seed.chroma} ${seed.hue})`;
    return [surface2, surface1, accent];
  }
  const surface2 = `oklch(0.92 ${sChroma} ${sHue})`;
  const surface1 = `oklch(0.985 ${sChroma} ${sHue})`;
  const accent = `oklch(0.54 ${seed.chroma} ${seed.hue})`;
  return [surface2, surface1, accent];
}

function createPalettePill(meta: ThemeMeta): HTMLSpanElement {
  const [surface2, surface1, accent] = themeSwatchColors(meta);
  const pill = document.createElement("span");
  pill.setAttribute("aria-hidden", "true");
  pill.className =
    "inline-flex h-3.5 w-7 shrink-0 overflow-hidden rounded-[4px] border border-[var(--sat-layout-border)]";
  for (const color of [surface2, surface1, accent]) {
    const seg = document.createElement("span");
    seg.className = "flex-1 h-full";
    seg.style.backgroundColor = color;
    pill.appendChild(seg);
  }
  return pill;
}

function findThemeMeta(id: ThemeId): ThemeMeta {
  return themes.find((t) => t.id === id) ?? themes[0]!;
}

export function mountSplashThemePicker(
  options: SplashThemePickerOptions,
): SplashThemePickerHandle {
  let committedThemeId: ThemeId = options.committedThemeId;
  let openSnapshotThemeId: ThemeId = options.committedThemeId;
  let open = false;
  let query = "";
  let activeIndex = 0;
  let destroyed = false;

  const applyPreview = (id: ThemeId) => {
    if (options.onPreviewTheme) {
      options.onPreviewTheme(id);
    } else if (typeof document !== "undefined") {
      applyThemeAttributes(document.documentElement, id);
    }
  };

  const row = document.createElement("div");
  row.setAttribute("data-splash-theme-picker", "");
  row.className = "flex items-center justify-between gap-3";

  const label = document.createElement("span");
  label.className = "sat-type-compact text-[var(--sat-text-secondary)]";
  label.textContent = "Choose theme";

  let pillSlot = createPalettePill(findThemeMeta(committedThemeId));
  const triggerLabel = document.createElement("span");
  triggerLabel.className = "truncate sat-type-compact font-medium text-[var(--sat-text-primary)]";
  triggerLabel.textContent = findThemeMeta(committedThemeId).label;

  const triggerChevron = createIconSvg("chevron-down", { size: 14 });
  if (triggerChevron) {
    triggerChevron.setAttribute("aria-hidden", "true");
    triggerChevron.classList.add("shrink-0", "text-[var(--sat-text-muted)]");
  }

  let searchInput: ReturnType<typeof mountVanillaInput> | null = null;
  let listEl: HTMLDivElement | null = null;
  let contentKeydownCleanup: (() => void) | null = null;

  const syncTrigger = () => {
    const meta = findThemeMeta(committedThemeId);
    const nextPill = createPalettePill(meta);
    pillSlot.replaceWith(nextPill);
    pillSlot = nextPill;
    triggerLabel.textContent = meta.label;
    popover.update({ ariaLabel: `Choose theme (${meta.label})` });
  };

  const filteredThemes = (): ThemeMeta[] => {
    const needle = query.trim().toLowerCase();
    if (!needle) return [...themes];
    return themes.filter(
      (t) =>
        t.label.toLowerCase().includes(needle) ||
        t.id.toLowerCase().includes(needle) ||
        t.mode.toLowerCase().includes(needle),
    );
  };

  const commitTheme = (id: ThemeId) => {
    committedThemeId = id;
    openSnapshotThemeId = id;
    open = false;
    query = "";
    applyPreview(id);
    options.onCommitTheme(id);
    syncTrigger();
    popover.setOpen(false);
  };

  const revertPreview = () => {
    applyPreview(openSnapshotThemeId);
  };

  const renderList = () => {
    if (!listEl) return;
    listEl.replaceChildren();
    const items = filteredThemes();
    if (items.length === 0) {
      activeIndex = -1;
      const empty = document.createElement("div");
      empty.className =
        "px-2.5 py-4 text-center sat-type-compact text-[var(--sat-text-muted)]";
      empty.textContent = "No matching themes";
      listEl.appendChild(empty);
      return;
    }

    if (activeIndex < 0 || activeIndex >= items.length) {
      const committedIdx = items.findIndex((t) => t.id === committedThemeId);
      activeIndex = committedIdx >= 0 ? committedIdx : 0;
    }

    items.forEach((meta, idx) => {
      const isSelected = meta.id === committedThemeId;
      const isHighlighted = idx === activeIndex;
      const optionEl = document.createElement("div");
      optionEl.setAttribute("role", "option");
      optionEl.setAttribute("id", `splash-theme-option-${meta.id}`);
      optionEl.setAttribute("aria-selected", isSelected ? "true" : "false");
      optionEl.setAttribute("data-theme-option", meta.id);
      if (isHighlighted) optionEl.setAttribute("data-highlighted", "");
      optionEl.className = isHighlighted
        ? "flex cursor-pointer items-center gap-2.5 rounded-[var(--sat-radius-sm)] px-2.5 py-1.5 sat-type-compact bg-[var(--sat-wash-hover)] text-[var(--sat-text-primary)]"
        : "flex cursor-pointer items-center gap-2.5 rounded-[var(--sat-radius-sm)] px-2.5 py-1.5 sat-type-compact text-[var(--sat-text-secondary)] hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-text-primary)]";

      const nameWrap = document.createElement("span");
      nameWrap.className = "min-w-0 flex-1 truncate font-medium";
      nameWrap.textContent = meta.label;

      const checkSlot = document.createElement("span");
      checkSlot.className = "flex size-4 shrink-0 items-center justify-center text-[var(--sat-accent-primary)]";
      if (isSelected) {
        const check = createIconSvg("check", { size: 13, stroke: 2.2 });
        if (check) {
          check.setAttribute("aria-hidden", "true");
          checkSlot.appendChild(check);
        }
      }

      optionEl.append(createPalettePill(meta), nameWrap, checkSlot);

      optionEl.addEventListener("pointerenter", () => {
        activeIndex = idx;
        applyPreview(meta.id);
        renderListHighlight();
      });
      optionEl.addEventListener("mousedown", (e) => {
        // Keep focus in the search input while clicking an option.
        e.preventDefault();
      });
      optionEl.addEventListener("click", () => {
        commitTheme(meta.id);
      });
      listEl!.appendChild(optionEl);
    });
  };

  const renderListHighlight = () => {
    if (!listEl) return;
    const optionsEls = listEl.querySelectorAll<HTMLElement>('[role="option"]');
    optionsEls.forEach((el, idx) => {
      const highlighted = idx === activeIndex;
      if (highlighted) el.setAttribute("data-highlighted", "");
      else el.removeAttribute("data-highlighted");
      el.className = highlighted
        ? "flex cursor-pointer items-center gap-2.5 rounded-[var(--sat-radius-sm)] px-2.5 py-1.5 sat-type-compact bg-[var(--sat-wash-hover)] text-[var(--sat-text-primary)]"
        : "flex cursor-pointer items-center gap-2.5 rounded-[var(--sat-radius-sm)] px-2.5 py-1.5 sat-type-compact text-[var(--sat-text-secondary)] hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-text-primary)]";
    });
  };

  const handleKeydown = (e: KeyboardEvent) => {
    const items = filteredThemes();
    if (e.key === "ArrowDown") {
      if (items.length === 0) return;
      e.preventDefault();
      e.stopPropagation();
      activeIndex = (activeIndex + 1 + items.length) % items.length;
      const target = items[activeIndex];
      if (target) applyPreview(target.id);
      renderListHighlight();
      const targetEl = listEl?.querySelector<HTMLElement>(`[data-theme-option="${target?.id}"]`);
      targetEl?.scrollIntoView?.({ block: "nearest" });
    } else if (e.key === "ArrowUp") {
      if (items.length === 0) return;
      e.preventDefault();
      e.stopPropagation();
      activeIndex = (activeIndex - 1 + items.length) % items.length;
      const target = items[activeIndex];
      if (target) applyPreview(target.id);
      renderListHighlight();
      const targetEl = listEl?.querySelector<HTMLElement>(`[data-theme-option="${target?.id}"]`);
      targetEl?.scrollIntoView?.({ block: "nearest" });
    } else if (e.key === "Enter") {
      if (items.length === 0 || activeIndex < 0 || activeIndex >= items.length) return;
      e.preventDefault();
      e.stopPropagation();
      commitTheme(items[activeIndex]!.id);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      open = false;
      revertPreview();
      popover.setOpen(false);
    }
  };

  const teardownContent = () => {
    contentKeydownCleanup?.();
    contentKeydownCleanup = null;
    searchInput?.destroy();
    searchInput = null;
    listEl = null;
  };

  const populateContent = (contentEl: HTMLDivElement) => {
    teardownContent();
    contentEl.setAttribute("data-splash-theme-popover", "");
    contentEl.replaceChildren();

    const inputWrap = document.createElement("div");
    inputWrap.className = "p-1.5 pb-1";

    const input = mountVanillaInput({
      type: "text",
      value: query,
      ariaLabel: "Search themes",
      attributes: { placeholder: "Search themes…" },
      className:
        "h-8 w-full rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2.5 sat-type-compact text-[var(--sat-text-primary)] placeholder:text-[var(--sat-text-muted)] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-[var(--sat-control-focus-ring)]",
      onValueChange: (val) => {
        query = val;
        activeIndex = 0;
        renderList();
        const items = filteredThemes();
        if (items[0]) applyPreview(items[0].id);
      },
    });
    searchInput = input;
    inputWrap.appendChild(input.element);

    listEl = document.createElement("div");
    listEl.setAttribute("role", "listbox");
    listEl.setAttribute("aria-label", "Themes");
    listEl.className = "max-h-[240px] overflow-y-auto p-1";

    contentEl.append(inputWrap, listEl);
    renderList();

    contentEl.addEventListener("keydown", handleKeydown);
    contentKeydownCleanup = () =>
      contentEl.removeEventListener("keydown", handleKeydown);

    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => {
        if (!destroyed && open) input.element.focus();
      });
    } else {
      input.element.focus();
    }
  };

  const popover = mountVanillaPopover({
    open: false,
    side: "top",
    align: "end",
    sideOffset: 6,
    ariaLabel: `Choose theme (${findThemeMeta(committedThemeId).label})`,
    triggerClassName:
      "inline-flex h-8 min-w-[152px] max-w-[200px] items-center gap-2 rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2.5 text-left transition-colors hover:bg-[var(--sat-wash-hover)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--sat-control-focus-ring)] cursor-pointer select-none",
    className:
      "z-50 w-[236px] overflow-hidden rounded-[var(--sat-radius-lg)] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] shadow-[var(--sat-shadow-lg)] outline-hidden select-none",
    onOpenChange: (nextOpen) => {
      if (nextOpen === open) return;
      open = nextOpen;
      if (nextOpen) {
        openSnapshotThemeId = committedThemeId;
        query = "";
        activeIndex = Math.max(
          0,
          themes.findIndex((t) => t.id === committedThemeId),
        );
      } else {
        revertPreview();
      }
      popover.setOpen(nextOpen);
    },
    onContentChange: (contentEl) => {
      if (contentEl) populateContent(contentEl);
      else teardownContent();
    },
  });

  popover.trigger.append(pillSlot, triggerLabel);
  if (triggerChevron) popover.trigger.appendChild(triggerChevron);

  row.append(label, popover.trigger);

  return {
    element: row,
    update(next) {
      if (next.committedThemeId !== committedThemeId) {
        committedThemeId = next.committedThemeId;
        if (!open) openSnapshotThemeId = committedThemeId;
        syncTrigger();
      }
    },
    isOpen: () => open,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (open) {
        open = false;
        revertPreview();
      }
      teardownContent();
      popover.destroy();
      row.remove();
    },
  };
}
