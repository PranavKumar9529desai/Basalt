import type { ThemeMeta } from "@workspace/theme/manifest";
import { DisposableStore } from "@workspace/utils/pure";
import { mountThemePreviewCard } from "./ThemePreviewCard.native";
import { MINI_CARD_WIDTH } from "./mini-geometry";

export interface ThemeCarouselOptions {
  themes: readonly ThemeMeta[];
  activeIndex: number;
  onSelectIndex: (index: number) => void;
  onConfirm?: (theme: ThemeMeta, origin?: { x: number; y: number }) => void;
  className?: string;
}

export interface ThemeCarouselHandle {
  readonly element: HTMLElement;
  update(next: Partial<ThemeCarouselOptions>): void;
  destroy(): void;
}

const VISIBLE_HALF = 2;
const MOUNT_HALF = VISIBLE_HALF + 1;
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";

interface VisibleCard {
  theme: ThemeMeta;
  index: number;
  offset: number;
  absOffset: number;
}

function computeVisibleCards(
  themes: readonly ThemeMeta[],
  activeIndex: number,
): VisibleCard[] {
  const count = themes.length;
  if (count === 0) return [];
  if (count <= VISIBLE_HALF * 2) {
    return themes.map((theme, index) => {
      const offset = index - activeIndex;
      return { theme, index, offset, absOffset: Math.abs(offset) };
    });
  }
  const half = count >= MOUNT_HALF * 2 + 1 ? MOUNT_HALF : VISIBLE_HALF;
  const list: VisibleCard[] = [];
  for (let offset = -half; offset <= half; offset += 1) {
    const index = (activeIndex + offset + count) % count;
    const theme = themes[index];
    if (theme) {
      list.push({ theme, index, offset, absOffset: Math.abs(offset) });
    }
  }
  return list;
}

interface CardRecord {
  wrapper: HTMLDivElement;
  host: HTMLDivElement;
  card: ReturnType<typeof mountThemePreviewCard>;
}

/**
 * Native 3D coverflow theme carousel (ADR-0151): keyed visible window of
 * theme preview cards with CSS transforms and staged-slot pre-mounting.
 */
export function mountThemeCarousel(
  container: HTMLElement,
  initial: ThemeCarouselOptions,
): ThemeCarouselHandle {
  let current: ThemeCarouselOptions = {
    ...initial,
    themes: [...initial.themes],
  };
  let destroyed = false;
  let viewportWidth =
    typeof window === "undefined" ? 1440 : window.innerWidth;

  const disposables = new DisposableStore();

  const section = document.createElement("section");
  section.setAttribute("aria-label", "Theme carousel");
  section.className = `relative flex w-full flex-col items-center justify-center overflow-visible py-4 select-none ${current.className ?? ""}`;

  const stage = document.createElement("div");
  stage.className =
    "relative flex h-[430px] w-full items-center justify-center sm:h-[470px] md:h-[500px]";
  stage.style.perspective = "900px";
  stage.style.transformStyle = "preserve-3d";

  const aura = document.createElement("div");
  aura.setAttribute("aria-hidden", "true");
  aura.className =
    "pointer-events-none absolute inset-0 -z-10 flex items-center justify-center overflow-visible";
  aura.style.zIndex = "-1";
  const bloom = document.createElement("div");
  bloom.className =
    "h-[400px] w-[640px] rounded-full opacity-30 blur-3xl transition-all duration-300 ease-out sm:w-[720px]";
  bloom.style.background =
    "radial-gradient(ellipse at center, var(--sat-accent-primary) 0%, color-mix(in oklch, var(--sat-accent-fill) 35%, transparent) 45%, transparent 70%)";
  bloom.style.transform = "translateZ(-30px)";
  aura.appendChild(bloom);

  const spotlight = document.createElement("div");
  spotlight.className =
    "mt-8 flex flex-col items-center text-center";
  const heading = document.createElement("h2");
  heading.className =
    "sat-type-display font-semibold tracking-tight text-[var(--sat-text-primary)] select-none drop-shadow-md";
  heading.style.fontSize = "calc(var(--sat-type-display) * 1.15)";
  spotlight.appendChild(heading);

  section.append(aura, stage, spotlight);
  container.appendChild(section);

  const records = new Map<string, CardRecord>();
  const order: string[] = [];

  const cardWidth = (): number =>
    Math.round(
      Math.min(
        720,
        Math.max(360, Math.min(viewportWidth * 0.56, viewportWidth - 240)),
      ),
    );

  const handleCardClick = (
    theme: ThemeMeta,
    index: number,
    isSelected: boolean,
    event?: MouseEvent,
  ): void => {
    if (isSelected) {
      const origin = event
        ? { x: Math.round(event.clientX), y: Math.round(event.clientY) }
        : undefined;
      current.onConfirm?.(theme, origin);
    } else {
      current.onSelectIndex(index);
    }
  };

  const sync = (): void => {
    if (destroyed) return;
    const themes = current.themes;
    const activeIndex = current.activeIndex;
    const activeTheme = themes[activeIndex] ?? themes[0];
    const width = cardWidth();
    const cards = computeVisibleCards(themes, activeIndex);
    const seen = new Set<string>();

    for (const entry of cards) {
      const id = entry.theme.id;
      seen.add(id);
      let record = records.get(id);
      if (!record) {
        const wrapper = document.createElement("div");
        const host = document.createElement("div");
        wrapper.appendChild(host);
        stage.appendChild(wrapper);
        const card = mountThemePreviewCard(host, {
          theme: entry.theme,
          isSelected: entry.offset === 0,
          width,
          onClick: (event) =>
            handleCardClick(entry.theme, entry.index, entry.offset === 0, event),
        });
        record = { wrapper, host, card };
        records.set(id, record);
      }
      const isSelected = entry.offset === 0;
      const { offset, absOffset } = entry;
      const sign = Math.sign(offset);
      const staged = absOffset > VISIBLE_HALF;
      const rotateY = isSelected ? 0 : -sign * 42;
      const translateX = isSelected
        ? 0
        : sign * (width * 0.44 * absOffset + (absOffset - 1) * 40);
      const translateZ = isSelected ? 90 : -absOffset * 150;
      const scale = isSelected ? 1 : Math.max(0.84, 1 - absOffset * 0.05);
      const opacity = isSelected ? 1 : Math.max(0.5, 1 - absOffset * 0.22);
      const cardBlur =
        staged || isSelected ? 0 : Math.min(absOffset * 1.1, 2.2);
      const zIndex = 50 - absOffset * 10;

      const wrapper = record.wrapper;
      wrapper.className = `absolute ${isSelected ? "cursor-default" : "cursor-pointer"}`;
      wrapper.style.transform = `translate3d(${translateX}px, 0, ${translateZ}px) rotateY(${rotateY}deg) scale(${scale})`;
      wrapper.style.filter = cardBlur > 0 ? `blur(${cardBlur}px)` : "none";
      wrapper.style.opacity = staged ? "0" : String(opacity);
      wrapper.style.zIndex = String(zIndex);
      wrapper.style.transition = `transform 180ms ${EASE}, opacity 180ms ${EASE}, filter 180ms ${EASE}, visibility 0s${staged ? " 180ms" : ""}`;
      wrapper.style.backfaceVisibility = "hidden";
      wrapper.style.willChange = "transform, opacity";
      wrapper.style.transformStyle = "preserve-3d";
      if (staged) wrapper.style.visibility = "hidden";
      else wrapper.style.removeProperty("visibility");
      if (staged) wrapper.style.contain = "layout paint";
      else wrapper.style.removeProperty("contain");
      if (staged) wrapper.style.pointerEvents = "none";
      else wrapper.style.removeProperty("pointer-events");

      record.card.update({
        theme: entry.theme,
        isSelected,
        width,
        onClick: (event) =>
          handleCardClick(entry.theme, entry.index, isSelected, event),
      });
    }

    for (const [id, record] of records) {
      if (seen.has(id)) continue;
      records.delete(id);
      record.card.destroy();
      record.wrapper.remove();
    }

    while (order.length) order.pop();
    for (const entry of cards) order.push(entry.theme.id);
    for (const id of order) {
      const record = records.get(id);
      if (record) stage.appendChild(record.wrapper);
    }

    if (activeTheme) {
      heading.textContent = activeTheme.label;
      if (!spotlight.parentElement) section.appendChild(spotlight);
    } else {
      spotlight.remove();
    }
    section.className = `relative flex w-full flex-col items-center justify-center overflow-visible py-4 select-none ${current.className ?? ""}`;
  };

  const onResize = (): void => {
    viewportWidth = window.innerWidth;
    sync();
  };
  disposables.addEventListener(window, "resize", onResize);

  sync();

  return {
    element: section,
    update(next) {
      if (destroyed) return;
      const themesChanged =
        next.themes !== undefined && next.themes !== current.themes;
      current = {
        ...current,
        ...next,
        ...(themesChanged ? { themes: [...(next.themes ?? [])] } : {}),
      };
      sync();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      disposables.dispose();
      for (const record of records.values()) {
        record.card.destroy();
        record.wrapper.remove();
      }
      records.clear();
      section.remove();
    },
  };
}

export { MINI_CARD_WIDTH };
