import {
  buildFolderPaths,
  POCKET_GLASS_DEFAULT,
  POCKET_GLASS_DROP,
} from "../lib/folderShape";
import { cn } from "@workspace/ui/lib/utils";

const SVG_NS = "http://www.w3.org/2000/svg";

function svgEl(
  tag: string,
  attrs: Record<string, string>,
): SVGElement {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) {
    el.setAttribute(name, value);
  }
  return el;
}

function uniqueId(): string {
  const uuid =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `folder-pocket-${uuid.replace(/[^a-zA-Z0-9_-]/g, "")}`;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ??
      false)
  );
}

export interface FolderShapeState {
  isDropTarget: boolean;
  isPressed: boolean;
  isArriving: boolean;
}

export interface FolderShapeHandle {
  readonly element: HTMLDivElement;
  readonly stackEl: HTMLDivElement;
  readonly pocketContentEl: HTMLDivElement;
  setState(next: Partial<FolderShapeState>): void;
  destroy(): void;
}

/**
 * Native SVG folder silhouette: top-left tab, curved shoulder cutout, middle
 * stack layer for paper previews, and clipped frosted-glass front pocket.
 */
export function mountFolderShape(options: {
  width: number;
  height: number;
  stackChildren?: readonly HTMLElement[];
  pocketContent?: HTMLElement;
}): FolderShapeHandle {
  const { width, height } = options;
  const paths = buildFolderPaths(width, height);
  const clipId = uniqueId();
  let state: FolderShapeState = {
    isDropTarget: false,
    isPressed: false,
    isArriving: false,
  };
  let arrivingAnimation: Animation | null = null;

  const root = document.createElement("div");
  root.dataset.folderShape = "true";
  root.className = cn(
    "relative h-full w-full select-none transition-transform duration-150 ease-out motion-reduce:transform-none motion-reduce:transition-none",
  );

  const backSvg = svgEl("svg", {
    "data-folder-back": "true",
    viewBox: `0 0 ${paths.width} ${paths.height}`,
    "aria-hidden": "true",
    class:
      "pointer-events-none absolute inset-0 z-10 size-full overflow-visible",
  });
  const backPath = svgEl("path", {
    d: paths.backPlate,
    fill: "var(--sat-surface-2)",
    stroke: "var(--sat-layout-border)",
    "stroke-width": "1",
    "vector-effect": "non-scaling-stroke",
    class:
      "transition-colors duration-200 motion-reduce:transition-none",
  });
  backSvg.appendChild(backPath);
  root.appendChild(backSvg);

  const stackEl = document.createElement("div");
  stackEl.dataset.folderStack = "true";
  stackEl.className = "relative z-20 h-full w-full";
  for (const child of options.stackChildren ?? []) stackEl.appendChild(child);
  root.appendChild(stackEl);

  const pocket = document.createElement("div");
  pocket.dataset.folderPocket = "true";
  pocket.className =
    "pointer-events-none absolute inset-x-0 bottom-0 top-[55%] z-30 transition-transform duration-200 ease-out motion-reduce:transform-none motion-reduce:transition-none";

  const defsHost = document.createElement("div");
  defsHost.className = "pointer-events-none absolute size-0";
  const defsSvg = svgEl("svg", {
    width: "0",
    height: "0",
    "aria-hidden": "true",
    class: "pointer-events-none absolute size-0",
  });
  const defs = svgEl("defs", {});
  const clip = svgEl("clipPath", {
    id: clipId,
    clipPathUnits: "objectBoundingBox",
  });
  clip.appendChild(svgEl("path", { d: paths.pocketClip }));
  defs.appendChild(clip);
  defsSvg.appendChild(defs);
  defsHost.appendChild(defsSvg);
  root.appendChild(defsHost);

  const glass = document.createElement("div");
  glass.dataset.folderPocketGlass = "true";
  glass.className =
    "pointer-events-none absolute inset-0 transition-[background] duration-200 motion-reduce:transition-none";
  glass.style.clipPath = `url(#${clipId})`;
  glass.style.backdropFilter = "blur(16px)";
  glass.style.background = POCKET_GLASS_DEFAULT;
  pocket.appendChild(glass);

  const rimSvg = svgEl("svg", {
    "data-folder-pocket-rim": "true",
    viewBox: `0 0 ${paths.width} ${paths.pocketHeight}`,
    "aria-hidden": "true",
    class:
      "pointer-events-none absolute inset-0 size-full overflow-visible",
  });
  const rimPath = svgEl("path", {
    d: paths.pocketOutline,
    fill: "none",
    stroke: "var(--sat-layout-border)",
    "stroke-width": "1",
    "vector-effect": "non-scaling-stroke",
    class:
      "transition-colors duration-200 motion-reduce:transition-none",
  });
  const specularPath = svgEl("path", {
    "data-folder-specular-rim": "true",
    d: paths.pocketTopRim,
    fill: "none",
    stroke:
      "color-mix(in oklch, var(--sat-text-primary) 18%, transparent)",
    "stroke-width": "1.5",
    "vector-effect": "non-scaling-stroke",
    style:
      "filter: drop-shadow(0 -1px 3px color-mix(in oklch, var(--sat-text-primary) 12%, transparent))",
    class:
      "transition-colors duration-200 motion-reduce:transition-none",
  });
  rimSvg.append(rimPath, specularPath);
  pocket.appendChild(rimSvg);

  const pocketContentEl = document.createElement("div");
  pocketContentEl.className = "relative z-10 h-full w-full";
  if (options.pocketContent) pocketContentEl.appendChild(options.pocketContent);
  pocket.appendChild(pocketContentEl);
  root.appendChild(pocket);

  const sync = () => {
    if (state.isDropTarget) {
      root.dataset.dropTarget = "true";
      backPath.setAttribute("stroke", "var(--sat-accent-primary)");
      backPath.setAttribute("stroke-width", "1.5");
      rimPath.setAttribute("stroke", "var(--sat-accent-primary)");
      rimPath.setAttribute("stroke-width", "1.5");
      rimSvg.style.overflow = "visible";
      specularPath.setAttribute("stroke", "var(--sat-accent-primary)");
      specularPath.style.filter = "none";
      glass.style.background = POCKET_GLASS_DROP;
      pocket.className =
        "pointer-events-none absolute inset-x-0 bottom-0 top-[55%] z-30 transition-transform duration-200 ease-out motion-reduce:transform-none motion-reduce:transition-none motion-safe:[transform:translateY(5px)_rotate(-1.6deg)]";
    } else {
      delete root.dataset.dropTarget;
      backPath.setAttribute("stroke", "var(--sat-layout-border)");
      backPath.setAttribute("stroke-width", "1");
      rimPath.setAttribute("stroke", "var(--sat-layout-border)");
      rimPath.setAttribute("stroke-width", "1");
      specularPath.setAttribute(
        "stroke",
        "color-mix(in oklch, var(--sat-text-primary) 18%, transparent)",
      );
      specularPath.style.filter =
        "drop-shadow(0 -1px 3px color-mix(in oklch, var(--sat-text-primary) 12%, transparent))";
      glass.style.background = POCKET_GLASS_DEFAULT;
      pocket.className = cn(
        "pointer-events-none absolute inset-x-0 bottom-0 top-[55%] z-30 transition-transform duration-200 ease-out motion-reduce:transform-none motion-reduce:transition-none",
        state.isPressed
          ? "motion-safe:[transform:translateY(3px)]"
          : "motion-safe:group-hover:[transform:translateY(2px)_rotate(-1deg)]",
      );
    }
    if (state.isPressed) root.dataset.pressed = "true";
    else delete root.dataset.pressed;
    root.className = cn(
      "relative h-full w-full select-none transition-transform duration-150 ease-out motion-reduce:transform-none motion-reduce:transition-none",
      state.isPressed &&
        "motion-safe:translate-y-0.5 motion-safe:scale-[0.992]",
    );
    if (state.isArriving) root.dataset.arriving = "true";
    else delete root.dataset.arriving;
    if (
      state.isArriving &&
      !arrivingAnimation &&
      typeof root.animate === "function" &&
      !prefersReducedMotion()
    ) {
      arrivingAnimation = root.animate(
        [
          { transform: "translateY(0px) scale(1)" },
          { transform: "translateY(3px) scale(0.985)" },
          { transform: "translateY(0px) scale(1)" },
        ],
        { duration: 260, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
      );
    } else if (!state.isArriving && arrivingAnimation) {
      arrivingAnimation.cancel();
      arrivingAnimation = null;
    }
  };
  sync();

  return {
    element: root,
    stackEl,
    pocketContentEl,
    setState(next) {
      state = { ...state, ...next };
      sync();
    },
    destroy() {
      arrivingAnimation?.cancel();
      arrivingAnimation = null;
      root.remove();
    },
  };
}
