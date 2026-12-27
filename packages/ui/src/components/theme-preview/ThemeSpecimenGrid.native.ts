import { createIconSvg } from "@workspace/icons";
import type { ThemeId, ThemeMeta } from "@workspace/theme/manifest";
import { mountVanillaButton } from "../ui/vanilla-primitive";
import type { VanillaControl } from "../ui/vanilla-primitive/shared";
import {
  deriveThemeSpecimenColors,
  orderThemesByPolarity,
} from "./themeSwatch";

export interface ThemeSpecimenGridOptions {
  themes: readonly ThemeMeta[];
  selectedThemeId: string;
  onSelectTheme: (themeId: ThemeId) => void;
}

export interface ThemeSpecimenGridHandle {
  readonly element: HTMLDivElement;
  update(next: Partial<ThemeSpecimenGridOptions>): void;
  destroy(): void;
}

const CARD_BASE_CLASS =
  "flex h-auto flex-col items-stretch justify-start overflow-hidden rounded-[8px] border text-left p-0 transition-colors cursor-pointer bg-[var(--sat-surface-2)] outline-hidden focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--sat-accent-primary)]";
const CARD_ACTIVE_CLASS = `${CARD_BASE_CLASS} border-[var(--sat-accent-primary)] ring-1 ring-[var(--sat-accent-primary)]`;
const CARD_INACTIVE_CLASS = `${CARD_BASE_CLASS} border-[var(--sat-layout-border-subtle)] hover:border-[var(--sat-layout-border)]`;

function themesSignature(themes: readonly ThemeMeta[]): string {
  return themes
    .map((t) => `${t.id}:${t.mode}:${t.label}:${t.seed?.surfaceProfile ?? ""}`)
    .join("|");
}

function buildSpecimenCanvas(meta: ThemeMeta): HTMLDivElement {
  const colors = deriveThemeSpecimenColors(meta);
  const canvasWrap = document.createElement("div");
  canvasWrap.setAttribute("aria-hidden", "true");
  canvasWrap.className =
    "h-[62px] w-full flex overflow-hidden border-b border-[var(--sat-layout-border-subtle)] pointer-events-none";

  // Left 22% recessed chrome sidebar strip
  const chrome = document.createElement("div");
  chrome.className = "h-full shrink-0 flex flex-col justify-center gap-1.5 px-1.5";
  chrome.style.width = "22%";
  chrome.style.backgroundColor = colors.chrome;
  chrome.style.borderRight = `1px solid ${colors.divider}`;

  const bar1 = document.createElement("span");
  bar1.style.height = "3px";
  bar1.style.width = "76%";
  bar1.style.borderRadius = "9999px";
  bar1.style.backgroundColor = colors.mutedInk;
  bar1.style.opacity = "0.45";

  const bar2 = document.createElement("span");
  bar2.style.height = "8px";
  bar2.style.width = "100%";
  bar2.style.borderRadius = "3px";
  bar2.style.backgroundColor = colors.accentWash;
  bar2.style.borderLeft = `2px solid ${colors.accent}`;

  const bar3 = document.createElement("span");
  bar3.style.height = "3px";
  bar3.style.width = "60%";
  bar3.style.borderRadius = "9999px";
  bar3.style.backgroundColor = colors.mutedInk;
  bar3.style.opacity = "0.45";

  chrome.append(bar1, bar2, bar3);

  // Right 78% elevated writing canvas
  const writing = document.createElement("div");
  writing.className = "flex-1 h-full p-2 flex flex-col justify-between min-w-0";
  writing.style.backgroundColor = colors.canvas;

  const topRow = document.createElement("div");
  topRow.className = "flex items-center justify-between gap-2";

  const aa = document.createElement("span");
  aa.className = "sat-type-title font-semibold leading-none";
  aa.style.color = colors.ink;
  aa.textContent = "Aa";

  const tag = document.createElement("span");
  tag.className =
    "sat-type-micro font-medium px-1.5 py-0.5 rounded-[4px] leading-none shrink-0";
  tag.style.backgroundColor = colors.accentWash;
  tag.style.color = colors.accent;
  tag.textContent = "#note";

  topRow.append(aa, tag);

  const codeRow = document.createElement("div");
  codeRow.className =
    "flex items-center gap-1 font-mono sat-type-micro leading-none whitespace-nowrap overflow-hidden";

  const kw = document.createElement("span");
  kw.style.color = colors.syntax.keyword;
  kw.textContent = "const";

  const ident = document.createElement("span");
  ident.style.color = colors.ink;
  ident.textContent = "ok";

  const eq = document.createElement("span");
  eq.style.color = colors.mutedInk;
  eq.textContent = "=";

  const str = document.createElement("span");
  str.style.color = colors.syntax.string;
  str.textContent = '"1"';

  codeRow.append(kw, ident, eq, str);
  writing.append(topRow, codeRow);
  canvasWrap.append(chrome, writing);
  return canvasWrap;
}

interface TileEntry {
  meta: ThemeMeta;
  button: VanillaControl<Record<string, unknown>>;
  checkSlot: HTMLSpanElement;
}

/**
 * 1:1 editorial specimen grid for Settings -> Appearance.
 * Organizes themes into Dark and Light sections with authentic OKLCH surface
 * hierarchy, typography contrast, accent, and syntax warmth samples.
 */
export function mountThemeSpecimenGrid(
  container: HTMLElement,
  initial: ThemeSpecimenGridOptions,
): ThemeSpecimenGridHandle {
  let current: ThemeSpecimenGridOptions = {
    ...initial,
    themes: [...initial.themes],
  };
  let destroyed = false;
  let lastThemesSig = "";
  const tiles: TileEntry[] = [];

  const root = document.createElement("div");
  root.setAttribute("data-theme-specimen-grid", "");
  root.setAttribute("role", "radiogroup");
  root.setAttribute("aria-label", "Theme");
  root.className = "space-y-3";

  const destroyTiles = (): void => {
    while (tiles.length > 0) {
      tiles.pop()!.button.destroy();
    }
  };

  const syncSelection = (): void => {
    for (const entry of tiles) {
      const isSelected = entry.meta.id === current.selectedThemeId;
      entry.button.update({
        className: isSelected ? CARD_ACTIVE_CLASS : CARD_INACTIVE_CLASS,
        attributes: {
          role: "radio",
          "aria-checked": isSelected ? "true" : "false",
          "data-theme-specimen": entry.meta.id,
        },
      });
      entry.checkSlot.replaceChildren();
      if (isSelected) {
        const icon = createIconSvg("check", { size: 13 });
        if (icon) {
          icon.setAttribute("aria-hidden", "true");
          entry.checkSlot.appendChild(icon);
        }
      }
    }
  };

  const rebuild = (): void => {
    destroyTiles();
    root.replaceChildren();

    const { dark, light } = orderThemesByPolarity(current.themes);
    const sections: Array<{ label: string; items: ThemeMeta[] }> = [];
    if (dark.length > 0) sections.push({ label: "Dark", items: dark });
    if (light.length > 0) sections.push({ label: "Light", items: light });

    for (const section of sections) {
      const group = document.createElement("div");
      group.className = "space-y-1.5";

      const heading = document.createElement("div");
      heading.className =
        "sat-type-label uppercase tracking-wider text-[var(--sat-text-muted)]";
      heading.textContent = section.label;

      const grid = document.createElement("div");
      grid.className = "grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2";

      for (const meta of section.items) {
        const isSelected = meta.id === current.selectedThemeId;
        const button = mountVanillaButton({
          type: "button",
          ariaLabel: meta.label,
          className: isSelected ? CARD_ACTIVE_CLASS : CARD_INACTIVE_CLASS,
          attributes: {
            role: "radio",
            "aria-checked": isSelected ? "true" : "false",
            "data-theme-specimen": meta.id,
          },
          onClick: () => {
            if (destroyed) return;
            current.onSelectTheme(meta.id);
          },
        });

        const canvas = buildSpecimenCanvas(meta);

        const footer = document.createElement("div");
        footer.className =
          "flex items-center justify-between gap-1.5 px-2.5 py-1.5 w-full";

        const metaLeft = document.createElement("div");
        metaLeft.className = "flex items-center gap-1.5 min-w-0";

        const nameEl = document.createElement("span");
        nameEl.className =
          "sat-type-compact font-medium text-[var(--sat-text-primary)] truncate";
        nameEl.textContent = meta.label;
        metaLeft.appendChild(nameEl);

        if (meta.seed?.surfaceProfile === "oled") {
          const badge = document.createElement("span");
          badge.className =
            "sat-type-micro rounded-[4px] bg-[var(--sat-wash-hover)] px-1 py-0.5 text-[var(--sat-text-muted)] shrink-0 leading-none";
          badge.textContent = "OLED";
          metaLeft.appendChild(badge);
        }

        const checkSlot = document.createElement("span");
        checkSlot.className =
          "flex size-3.5 shrink-0 items-center justify-center text-[var(--sat-accent-primary)]";
        checkSlot.setAttribute("aria-hidden", "true");

        footer.append(metaLeft, checkSlot);
        button.element.append(canvas, footer);

        tiles.push({
          meta,
          button: button as unknown as VanillaControl<Record<string, unknown>>,
          checkSlot,
        });
        grid.appendChild(button.element);
      }

      group.append(heading, grid);
      root.appendChild(group);
    }

    lastThemesSig = themesSignature(current.themes);
    syncSelection();
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (destroyed || tiles.length === 0) return;
    let delta = 0;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") delta = 1;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") delta = -1;
    if (delta === 0) return;

    const currentIdx = tiles.findIndex(
      (t) => t.button.element === document.activeElement,
    );
    if (currentIdx < 0) return;
    event.preventDefault();
    const nextIdx = (currentIdx + delta + tiles.length) % tiles.length;
    const nextTile = tiles[nextIdx];
    if (!nextTile) return;
    nextTile.button.element.focus();
    current.onSelectTheme(nextTile.meta.id);
  };

  root.addEventListener("keydown", onKeyDown);
  rebuild();
  container.appendChild(root);

  return {
    element: root,
    update(next) {
      if (destroyed) return;
      const nextThemes = next.themes ? [...next.themes] : current.themes;
      current = {
        ...current,
        ...next,
        themes: nextThemes,
      };
      if (themesSignature(current.themes) !== lastThemesSig) {
        rebuild();
      } else {
        syncSelection();
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      root.removeEventListener("keydown", onKeyDown);
      destroyTiles();
      root.remove();
    },
  };
}
