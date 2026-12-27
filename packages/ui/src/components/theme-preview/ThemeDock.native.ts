import type { ThemeMeta } from "@workspace/theme/manifest";
import { mountVanillaButton } from "../ui/vanilla-primitive";
import type { VanillaControl } from "../ui/vanilla-primitive/shared";
import { deriveThemeSpecimenColors } from "./themeSwatch";

export interface ThemeDockOptions {
  themes: readonly ThemeMeta[];
  activeIndex: number;
  onSelectIndex: (index: number) => void;
  onConfirm: (theme: ThemeMeta, origin?: { x: number; y: number }) => void;
}

export interface ThemeDockHandle {
  readonly element: HTMLDivElement;
  update(next: Partial<ThemeDockOptions>): void;
  destroy(): void;
}

export const THEME_DOCK_HOVER_INTENT_MS = 45;

const CHIP_BUTTON_BASE_CLASS =
  "flex flex-col items-center gap-1.5 rounded-[7px] px-1.5 py-1.5 border-0 cursor-pointer outline-hidden shrink-0 group transition-colors duration-150 focus-visible:outline-hidden";
const CHIP_BUTTON_ACTIVE_CLASS = `${CHIP_BUTTON_BASE_CLASS} bg-[var(--sat-wash-hover)]`;
const CHIP_BUTTON_INACTIVE_CLASS = `${CHIP_BUTTON_BASE_CLASS} bg-transparent hover:bg-[var(--sat-wash-hover)]`;

const TILE_BASE_CLASS =
  "relative flex h-[42px] w-[66px] shrink-0 overflow-hidden rounded-[6px] border pointer-events-none";
const TILE_ACTIVE_CLASS = `${TILE_BASE_CLASS} border-transparent`;
const TILE_INACTIVE_CLASS = `${TILE_BASE_CLASS} border-[var(--sat-layout-border)]`;

const LABEL_BASE_CLASS =
  "sat-type-label leading-none truncate max-w-[68px] pointer-events-none";
const LABEL_ACTIVE_CLASS = `${LABEL_BASE_CLASS} text-[var(--sat-text-primary)] font-medium`;
const LABEL_INACTIVE_CLASS = `${LABEL_BASE_CLASS} text-[var(--sat-text-muted)] group-hover:text-[var(--sat-text-secondary)]`;

const ACTIVE_BORDER_SHADOW = "inset 0 0 0 1.5px var(--sat-accent-primary)";

function eventOrigin(
  event: Event | undefined,
  fallbackEl: HTMLElement,
): { x: number; y: number } {
  if (
    event &&
    "clientX" in event &&
    "clientY" in event &&
    typeof (event as MouseEvent).clientX === "number" &&
    typeof (event as MouseEvent).clientY === "number" &&
    ((event as MouseEvent).clientX !== 0 || (event as MouseEvent).clientY !== 0)
  ) {
    return {
      x: Math.round((event as MouseEvent).clientX),
      y: Math.round((event as MouseEvent).clientY),
    };
  }
  const rect = fallbackEl.getBoundingClientRect();
  return {
    x: Math.round(rect.left + rect.width / 2),
    y: Math.round(rect.top + rect.height / 2),
  };
}

function themesSignature(themes: readonly ThemeMeta[]): string {
  return themes
    .map((t) => `${t.id}:${t.mode}:${t.seed?.surfaceProfile ?? ""}`)
    .join("|");
}

function buildChipTileContent(meta: ThemeMeta): DocumentFragment {
  const colors = deriveThemeSpecimenColors(meta);
  const frag = document.createDocumentFragment();

  const chrome = document.createElement("span");
  chrome.className = "h-full shrink-0";
  chrome.style.width = "26%";
  chrome.style.backgroundColor = colors.chrome;
  chrome.style.borderRight = `1px solid ${colors.divider}`;

  const canvas = document.createElement("span");
  canvas.className = "flex flex-1 h-full flex-col justify-between p-2";
  canvas.style.backgroundColor = colors.canvas;

  const inkBar = document.createElement("span");
  inkBar.style.height = "3.5px";
  inkBar.style.width = "72%";
  inkBar.style.borderRadius = "9999px";
  inkBar.style.backgroundColor = colors.ink;

  const accentRow = document.createElement("span");
  accentRow.className = "flex items-center gap-1.5";

  const accentDot = document.createElement("span");
  accentDot.style.width = "6px";
  accentDot.style.height = "6px";
  accentDot.style.borderRadius = "9999px";
  accentDot.style.flexShrink = "0";
  accentDot.style.backgroundColor = colors.accent;

  const mutedBar = document.createElement("span");
  mutedBar.style.height = "2.5px";
  mutedBar.style.flex = "1";
  mutedBar.style.borderRadius = "9999px";
  mutedBar.style.backgroundColor = colors.mutedInk;
  mutedBar.style.opacity = "0.55";

  accentRow.append(accentDot, mutedBar);
  canvas.append(inkBar, accentRow);
  frag.append(chrome, canvas);
  return frag;
}

interface ChipEntry {
  index: number;
  meta: ThemeMeta;
  button: VanillaControl<Record<string, unknown>>;
  tileEl: HTMLSpanElement;
  borderEl: HTMLSpanElement;
  labelEl: HTMLSpanElement;
  cleanup: () => void;
}

/**
 * Single-row architectural floating theme dock for unobstructed live-canvas
 * preview: concentric shell/cradle/tile geometry, crisp inset accent border
 * on the active chip, polarity divider, and hover-intent damping.
 */
export function mountThemeDock(
  container: HTMLElement,
  initial: ThemeDockOptions,
): ThemeDockHandle {
  let current: ThemeDockOptions = {
    ...initial,
    themes: [...initial.themes],
  };
  let destroyed = false;
  let lastThemesSig = "";
  let hoverTimer: ReturnType<typeof setTimeout> | null = null;
  const chips: ChipEntry[] = [];

  const clearHoverTimer = (): void => {
    if (hoverTimer !== null) {
      clearTimeout(hoverTimer);
      hoverTimer = null;
    }
  };

  const root = document.createElement("div");
  root.setAttribute("data-theme-dock", "");
  root.setAttribute("role", "group");
  root.setAttribute("aria-label", "Theme switcher");
  root.className =
    "bg-[var(--sat-editor-popover-bg)] border border-[var(--sat-layout-border)] shadow-[var(--sat-shadow-lg)] rounded-[12px] p-2 w-fit max-w-[min(94vw,940px)] pointer-events-auto select-none";

  const strip = document.createElement("div");
  strip.setAttribute("data-theme-dock-strip", "");
  strip.className = "flex items-center gap-1 overflow-x-auto";

  root.appendChild(strip);
  container.appendChild(root);

  const clampIndex = (index: number): number => {
    const count = current.themes.length;
    if (count === 0) return -1;
    return Math.max(0, Math.min(count - 1, index));
  };

  const destroyChips = (): void => {
    clearHoverTimer();
    while (chips.length > 0) {
      const entry = chips.pop()!;
      entry.cleanup();
      entry.button.destroy();
    }
  };

  const rebuildChips = (): void => {
    destroyChips();
    strip.replaceChildren();

    const darkIndices: number[] = [];
    const lightIndices: number[] = [];
    current.themes.forEach((meta, idx) => {
      if (meta.mode === "light") lightIndices.push(idx);
      else darkIndices.push(idx);
    });

    const appendChip = (idx: number): void => {
      const meta = current.themes[idx];
      if (!meta) return;
      const isSelected = idx === clampIndex(current.activeIndex);

      const tileEl = document.createElement("span");
      tileEl.setAttribute("aria-hidden", "true");
      tileEl.className = isSelected ? TILE_ACTIVE_CLASS : TILE_INACTIVE_CLASS;
      tileEl.appendChild(buildChipTileContent(meta));

      const borderEl = document.createElement("span");
      borderEl.setAttribute("data-theme-chip-border", "");
      borderEl.setAttribute("aria-hidden", "true");
      borderEl.className = "pointer-events-none absolute inset-0 rounded-[6px]";
      borderEl.style.boxShadow = isSelected ? ACTIVE_BORDER_SHADOW : "none";
      tileEl.appendChild(borderEl);

      const labelEl = document.createElement("span");
      labelEl.setAttribute("data-theme-chip-label", "");
      labelEl.setAttribute("aria-hidden", "true");
      labelEl.className = isSelected ? LABEL_ACTIVE_CLASS : LABEL_INACTIVE_CLASS;
      labelEl.textContent = meta.label;

      const button = mountVanillaButton({
        type: "button",
        ariaLabel: meta.label,
        className: isSelected
          ? CHIP_BUTTON_ACTIVE_CLASS
          : CHIP_BUTTON_INACTIVE_CLASS,
        attributes: {
          "data-theme-chip": meta.id,
          "aria-pressed": isSelected ? "true" : "false",
          tabindex: isSelected ? "0" : "-1",
          ...(isSelected ? { "data-active": "" } : {}),
        },
        onClick: (event) => {
          clearHoverTimer();
          if (destroyed) return;
          current.onConfirm(meta, eventOrigin(event, tileEl));
        },
      });
      button.element.append(tileEl, labelEl);

      const onPointerEnter = () => {
        clearHoverTimer();
        if (destroyed || idx === current.activeIndex) return;
        hoverTimer = setTimeout(() => {
          hoverTimer = null;
          if (destroyed || idx === current.activeIndex) return;
          current.onSelectIndex(idx);
        }, THEME_DOCK_HOVER_INTENT_MS);
      };
      const onPointerLeave = () => {
        clearHoverTimer();
      };
      button.element.addEventListener("pointerenter", onPointerEnter);
      button.element.addEventListener("pointerleave", onPointerLeave);

      chips.push({
        index: idx,
        meta,
        button: button as unknown as VanillaControl<Record<string, unknown>>,
        tileEl,
        borderEl,
        labelEl,
        cleanup: () => {
          button.element.removeEventListener("pointerenter", onPointerEnter);
          button.element.removeEventListener("pointerleave", onPointerLeave);
        },
      });
      strip.appendChild(button.element);
    };

    for (const idx of darkIndices) appendChip(idx);
    if (darkIndices.length > 0 && lightIndices.length > 0) {
      const divider = document.createElement("div");
      divider.setAttribute("aria-hidden", "true");
      divider.className =
        "h-11 w-px shrink-0 bg-[var(--sat-layout-border)] mx-1.5 self-center";
      strip.appendChild(divider);
    }
    for (const idx of lightIndices) appendChip(idx);

    lastThemesSig = themesSignature(current.themes);
  };

  const syncSelection = (scrollIntoView: boolean): void => {
    const safeIdx = clampIndex(current.activeIndex);
    for (const entry of chips) {
      const isSelected = entry.index === safeIdx;
      entry.button.update({
        className: isSelected
          ? CHIP_BUTTON_ACTIVE_CLASS
          : CHIP_BUTTON_INACTIVE_CLASS,
        attributes: {
          "data-theme-chip": entry.meta.id,
          "aria-pressed": isSelected ? "true" : "false",
          tabindex: isSelected ? "0" : "-1",
          ...(isSelected ? { "data-active": "" } : {}),
        },
      });
      entry.tileEl.className = isSelected
        ? TILE_ACTIVE_CLASS
        : TILE_INACTIVE_CLASS;
      entry.borderEl.style.boxShadow = isSelected
        ? ACTIVE_BORDER_SHADOW
        : "none";
      entry.labelEl.className = isSelected
        ? LABEL_ACTIVE_CLASS
        : LABEL_INACTIVE_CLASS;
      if (isSelected && scrollIntoView) {
        entry.button.element.scrollIntoView?.({
          block: "nearest",
          inline: "nearest",
        });
      }
    }
  };

  rebuildChips();
  syncSelection(false);

  return {
    element: root,
    update(next) {
      if (destroyed) return;
      const prevIdx = current.activeIndex;
      const nextThemes = next.themes ? [...next.themes] : current.themes;
      current = {
        ...current,
        ...next,
        themes: nextThemes,
      };
      const sig = themesSignature(current.themes);
      if (sig !== lastThemesSig) {
        rebuildChips();
      }
      syncSelection(current.activeIndex !== prevIdx);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      destroyChips();
      root.remove();
    },
  };
}
