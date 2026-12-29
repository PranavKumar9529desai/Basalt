import {
  mountVanillaButton,
  type VanillaButtonOptions,
  type VanillaControl,
} from "@workspace/ui/components/ui/vanilla-primitive";
import type { CanvasCamera } from "./engine/camera";

const SVG_NS = "http://www.w3.org/2000/svg";

export interface CanvasDomOptions {
  readonly onKeepMine: () => void;
  readonly onReload: () => void;
}

export interface CanvasDom {
  readonly wrapperEl: HTMLDivElement;
  readonly worldEl: HTMLDivElement;
  syncCamera(camera: CanvasCamera): void;
  setConflict(hasConflict: boolean): void;
  destroy(): void;
}

function makePatternId(): string {
  return `canvas-grid-${Math.random().toString(36).slice(2, 10)}`;
}

export function createCanvasDom(
  containerEl: HTMLElement,
  options: CanvasDomOptions,
): CanvasDom {
  const patternId = makePatternId();
  const wrapper = document.createElement("div");
  wrapper.className = "canvas-wrapper";
  wrapper.tabIndex = -1;

  const background = document.createElementNS(SVG_NS, "svg");
  background.setAttribute("class", "canvas-background");
  background.setAttribute("aria-hidden", "true");
  background.setAttribute("data-canvas-background", "");
  const defs = document.createElementNS(SVG_NS, "defs");
  const pattern = document.createElementNS(SVG_NS, "pattern");
  pattern.setAttribute("id", patternId);
  pattern.setAttribute("patternUnits", "userSpaceOnUse");
  pattern.setAttribute("width", "20");
  pattern.setAttribute("height", "20");
  const dot = document.createElementNS(SVG_NS, "circle");
  dot.setAttribute("cx", "1");
  dot.setAttribute("cy", "1");
  dot.setAttribute("r", "0.7");
  pattern.appendChild(dot);
  defs.appendChild(pattern);
  const grid = document.createElementNS(SVG_NS, "rect");
  grid.setAttribute("width", "100%");
  grid.setAttribute("height", "100%");
  grid.setAttribute("fill", `url(#${patternId})`);
  background.appendChild(defs);
  background.appendChild(grid);

  const banner = document.createElement("div");
  banner.className = "canvas-conflict-banner";
  banner.setAttribute("role", "alert");
  banner.setAttribute("data-canvas-conflict-banner", "");
  banner.hidden = true;
  const bannerText = document.createElement("span");
  bannerText.className = "canvas-conflict-text";
  bannerText.textContent =
    "File changed externally. Keep your edits or reload from disk?";
  const keepBtn: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
    type: "button",
    className: "canvas-conflict-keep",
    onClick: () => options.onKeepMine(),
  });
  keepBtn.element.textContent = "Keep mine";
  const reloadBtn: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
    type: "button",
    className: "canvas-conflict-reload",
    onClick: () => options.onReload(),
  });
  reloadBtn.element.textContent = "Reload from disk";
  banner.append(bannerText, keepBtn.element, reloadBtn.element);

  const world = document.createElement("div");
  world.className = "canvas";

  wrapper.append(background, world, banner);
  containerEl.replaceChildren(wrapper);

  let destroyed = false;

  return {
    wrapperEl: wrapper,
    worldEl: world,
    syncCamera(camera) {
      if (destroyed) return;
      wrapper.style.setProperty(
        "--zoom-multiplier",
        String(camera.zoomMultiplier()),
      );
      wrapper.classList.toggle("mod-zoomed-out", camera.isZoomedOut());
      world.style.transform = camera.cssTransform();
      const gap = Math.max(0.5, camera.gridSpacing() * camera.scale);
      const offsetX =
        ((camera.viewportWidth / 2 - camera.x * camera.scale) % gap + gap) %
        gap;
      const offsetY =
        ((camera.viewportHeight / 2 - camera.y * camera.scale) % gap + gap) %
        gap;
      pattern.setAttribute("width", String(gap));
      pattern.setAttribute("height", String(gap));
      pattern.setAttribute(
        "patternTransform",
        `translate(${offsetX} ${offsetY})`,
      );
    },
    setConflict(hasConflict) {
      if (destroyed) return;
      banner.hidden = !hasConflict;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      keepBtn.destroy();
      reloadBtn.destroy();
      wrapper.remove();
    },
  };
}
