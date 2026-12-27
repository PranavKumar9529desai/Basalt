import { createIconSvg } from "@workspace/icons";
import { themes, type ThemeId, type ThemeMeta } from "@workspace/theme/manifest";
import { applyThemeAttributes } from "@workspace/ui/lib/theme";
import {
  mountVanillaButton,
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
 * Derive a 4-slice miniature workspace swatch (chrome, canvas, accent, ink)
 * matching the reference theme picker strip using each theme's manifest seed.
 */
function themeSwatchSlices(meta: ThemeMeta): Array<{ color: string; flex: string }> {
  const seed = meta.seed;
  if (!seed) {
    return [
      { color: "var(--sat-surface-2)", flex: "22" },
      { color: "var(--sat-surface-1)", flex: "60" },
      { color: "var(--sat-accent-primary)", flex: "12" },
      { color: "var(--sat-text-primary)", flex: "6" },
    ];
  }
  const sHue = seed.surfaceHue ?? seed.hue;
  const sChroma = seed.surfaceChroma ?? 0.005;
  if (meta.mode === "dark") {
    const chrome =
      seed.surfaceProfile === "oled"
        ? `oklch(0.05 ${sChroma} ${sHue})`
        : `oklch(0.14 ${sChroma} ${sHue})`;
    const canvas =
      seed.surfaceProfile === "oled"
        ? `oklch(0.12 ${sChroma} ${sHue})`
        : `oklch(0.22 ${sChroma} ${sHue})`;
    const accent = `oklch(0.72 ${seed.chroma} ${seed.hue})`;
    const ink = `oklch(0.84 ${Math.min(sChroma * 2, 0.03)} ${sHue})`;
    return [
      { color: chrome, flex: "22" },
      { color: canvas, flex: "60" },
      { color: accent, flex: "12" },
      { color: ink, flex: "6" },
    ];
  }
  const chrome = `oklch(0.91 ${sChroma} ${sHue})`;
  const canvas = `oklch(0.985 ${sChroma} ${sHue})`;
  const accent = `oklch(0.56 ${seed.chroma} ${seed.hue})`;
  const ink = `oklch(0.32 ${Math.min(sChroma * 2, 0.03)} ${sHue})`;
  return [
    { color: chrome, flex: "22" },
    { color: canvas, flex: "60" },
    { color: accent, flex: "12" },
    { color: ink, flex: "6" },
  ];
}

function createPalettePill(meta: ThemeMeta): HTMLSpanElement {
  const pill = document.createElement("span");
  pill.setAttribute("aria-hidden", "true");
  pill.className =
    "inline-flex h-3 w-10 shrink-0 overflow-hidden rounded-[4px] border border-[var(--sat-layout-border)]";
  for (const slice of themeSwatchSlices(meta)) {
    const seg = document.createElement("span");
    seg.className = "h-full";
    seg.style.flex = slice.flex;
    seg.style.backgroundColor = slice.color;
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
  const optionControls: Array<{ destroy(): void }> = [];
  const listId = "splash-theme-listbox";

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

  const destroyOptionControls = () => {
    while (optionControls.length > 0) optionControls.pop()?.destroy();
  };

  const renderList = () => {
    if (!listEl) return;
    destroyOptionControls();
    listEl.replaceChildren();
    const items = filteredThemes();
    if (items.length === 0) {
      activeIndex = -1;
      const empty = document.createElement("div");
      empty.className =
        "px-2.5 py-4 text-center sat-type-compact text-[var(--sat-text-muted)]";
      empty.textContent = "No matching themes";
      listEl.appendChild(empty);
      syncActiveDescendant();
      return;
    }

    if (activeIndex < 0 || activeIndex >= items.length) {
      const committedIdx = items.findIndex((t) => t.id === committedThemeId);
      activeIndex = committedIdx >= 0 ? committedIdx : 0;
    }

    items.forEach((meta, idx) => {
      const isSelected = meta.id === committedThemeId;
      const isHighlighted = idx === activeIndex;
      const optBtn = mountVanillaButton({
        type: "button",
        ariaLabel: meta.label,
        attributes: {
          role: "option",
          id: `splash-theme-option-${meta.id}`,
          "aria-selected": isSelected ? "true" : "false",
          "data-theme-option": meta.id,
          tabindex: -1,
          ...(isHighlighted ? { "data-highlighted": "" } : {}),
        },
        className: isHighlighted
          ? "flex h-auto w-full cursor-pointer items-center justify-start gap-2.5 rounded-[6px] px-2.5 py-1.5 text-left sat-type-compact bg-[var(--sat-wash-hover)] text-[var(--sat-text-primary)] outline-hidden"
          : "flex h-auto w-full cursor-pointer items-center justify-start gap-2.5 rounded-[6px] px-2.5 py-1.5 text-left sat-type-compact text-[var(--sat-text-secondary)] hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-text-primary)] outline-hidden",
        onClick: () => commitTheme(meta.id),
      });
      optionControls.push(optBtn);

      const optionEl = optBtn.element;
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

      const previewThis = () => {
        activeIndex = idx;
        applyPreview(meta.id);
        renderListHighlight();
        syncActiveDescendant();
      };
      optionEl.addEventListener("pointerenter", previewThis);
      optionEl.addEventListener("focus", previewThis);
      optionEl.addEventListener("mousedown", (e) => {
        e.preventDefault();
      });
      listEl!.appendChild(optionEl);
    });
    syncActiveDescendant();
  };

  const syncActiveDescendant = () => {
    if (!searchInput) return;
    const items = filteredThemes();
    const target = activeIndex >= 0 ? items[activeIndex] : undefined;
    if (target) {
      searchInput.element.setAttribute(
        "aria-activedescendant",
        `splash-theme-option-${target.id}`,
      );
    } else {
      searchInput.element.removeAttribute("aria-activedescendant");
    }
  };

  const renderListHighlight = () => {
    if (!listEl) return;
    const optionsEls = listEl.querySelectorAll<HTMLElement>('[role="option"]');
    optionsEls.forEach((el, idx) => {
      const highlighted = idx === activeIndex;
      if (highlighted) el.setAttribute("data-highlighted", "");
      else el.removeAttribute("data-highlighted");
      el.className = highlighted
        ? "flex h-auto w-full cursor-pointer items-center justify-start gap-2.5 rounded-[6px] px-2.5 py-1.5 text-left sat-type-compact bg-[var(--sat-wash-hover)] text-[var(--sat-text-primary)] outline-hidden"
        : "flex h-auto w-full cursor-pointer items-center justify-start gap-2.5 rounded-[6px] px-2.5 py-1.5 text-left sat-type-compact text-[var(--sat-text-secondary)] hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-text-primary)] outline-hidden";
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
      syncActiveDescendant();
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
      syncActiveDescendant();
      const targetEl = listEl?.querySelector<HTMLElement>(`[data-theme-option="${target?.id}"]`);
      targetEl?.scrollIntoView?.({ block: "nearest" });
    } else if (e.key === "Home") {
      if (items.length === 0) return;
      e.preventDefault();
      e.stopPropagation();
      activeIndex = 0;
      applyPreview(items[0]!.id);
      renderListHighlight();
      syncActiveDescendant();
      listEl?.querySelector<HTMLElement>(`[data-theme-option="${items[0]!.id}"]`)?.scrollIntoView?.({ block: "nearest" });
    } else if (e.key === "End") {
      if (items.length === 0) return;
      e.preventDefault();
      e.stopPropagation();
      activeIndex = items.length - 1;
      applyPreview(items[activeIndex]!.id);
      renderListHighlight();
      syncActiveDescendant();
      listEl?.querySelector<HTMLElement>(`[data-theme-option="${items[activeIndex]!.id}"]`)?.scrollIntoView?.({ block: "nearest" });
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
    destroyOptionControls();
    searchInput?.destroy();
    searchInput = null;
    listEl = null;
  };

  const populateContent = (contentEl: HTMLDivElement) => {
    teardownContent();
    contentEl.setAttribute("data-splash-theme-popover", "");
    contentEl.replaceChildren();

    const inputWrap = document.createElement("div");
    inputWrap.className =
      "flex items-center gap-2 border-b border-[var(--sat-layout-border-subtle)] px-2.5 py-2";
    const searchIcon = createIconSvg("search", { size: 14 });
    if (searchIcon) {
      searchIcon.setAttribute("aria-hidden", "true");
      searchIcon.classList.add("shrink-0", "text-[var(--sat-text-muted)]");
      inputWrap.appendChild(searchIcon);
    }

    const input = mountVanillaInput({
      type: "text",
      value: query,
      ariaLabel: "Search themes",
      attributes: {
        placeholder: "Search themes",
        "aria-controls": listId,
      },
      className:
        "h-6 w-full min-w-0 border-0 bg-transparent p-0 sat-type-compact text-[var(--sat-text-primary)] placeholder:text-[var(--sat-text-muted)] shadow-none outline-hidden focus-visible:outline-hidden focus-visible:ring-0",
      onValueChange: (val) => {
        query = val;
        input.update({ value: val });
        activeIndex = 0;
        renderList();
        const items = filteredThemes();
        if (items[0]) applyPreview(items[0].id);
      },
    });
    searchInput = input;
    inputWrap.appendChild(input.element);

    listEl = document.createElement("div");
    listEl.setAttribute("id", listId);
    listEl.setAttribute("role", "listbox");
    listEl.setAttribute("aria-label", "Themes");
    listEl.className = "max-h-[220px] overflow-y-auto p-1";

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
    side: "bottom",
    align: "end",
    sideOffset: 6,
    ariaLabel: `Choose theme (${findThemeMeta(committedThemeId).label})`,
    triggerClassName:
      "inline-flex h-8 w-fit shrink-0 items-center justify-center gap-2 rounded-[6px] border border-[var(--sat-layout-border-subtle)] bg-transparent px-2.5 text-left transition-colors hover:border-[var(--sat-layout-border)] hover:bg-[var(--sat-wash-hover)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--sat-control-focus-ring)] cursor-pointer select-none",
    className:
      "z-50 w-[236px] overflow-hidden rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] shadow-[var(--sat-shadow-lg)] outline-hidden select-none",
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

  const handleTriggerKeydown = (e: KeyboardEvent) => {
    if (destroyed || open) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      e.stopPropagation();
      openSnapshotThemeId = committedThemeId;
      open = true;
      const curIdx = Math.max(0, themes.findIndex((t) => t.id === committedThemeId));
      const step = e.key === "ArrowDown" ? 1 : -1;
      activeIndex = (curIdx + step + themes.length) % themes.length;
      const target = themes[activeIndex];
      if (target) applyPreview(target.id);
      popover.setOpen(true);
    }
  };
  popover.trigger.addEventListener("keydown", handleTriggerKeydown);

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
      popover.trigger.removeEventListener("keydown", handleTriggerKeydown);
      popover.destroy();
      row.remove();
    },
  };
}
