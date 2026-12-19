import { computeReflow, type RectMap } from "../components/tabs/reflow/geometry";
import { prefersReducedMotion } from "./reducedMotion";
import { ReflowPlayer, type ReflowStep } from "./reflowPlayer";

const ROW_ATTRIBUTE = "data-reflow-key";
const REDUCED_QUERY = "(prefers-reduced-motion: reduce)";

interface RowGroups {
  groups: Map<string, HTMLElement[]>;
  representatives: Map<string, HTMLElement>;
}

function rowsIn(container: HTMLElement): RowGroups {
  const groups = new Map<string, HTMLElement[]>();
  const representatives = new Map<string, HTMLElement>();
  for (const row of container.querySelectorAll<HTMLElement>(
    `[${ROW_ATTRIBUTE}]`,
  )) {
    const key = row.dataset.reflowKey;
    if (!key) continue;
    const group = groups.get(key);
    if (group) {
      group.push(row);
    } else {
      groups.set(key, [row]);
      representatives.set(key, row);
    }
  }
  return { groups, representatives };
}

/** Framework-free owner of the keyed-row FLIP beat for prompt lists. */
export class ListReflow {
  private readonly player: ReflowPlayer;
  private previousRects: RectMap = new Map();
  private previousKeys: string[] = [];
  private wasEnabled = false;
  private enabled = true;
  private reducedMotion: boolean;
  private removeMotionListener: (() => void) | null = null;

  constructor() {
    this.reducedMotion = prefersReducedMotion();
    this.player = new ReflowPlayer(this.reducedMotion);
    this.listenMotion();
  }

  private listenMotion(): void {
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function" ||
      this.removeMotionListener
    ) {
      return;
    }
    const query = window.matchMedia(REDUCED_QUERY);
    const onChange = () => {
      const next = prefersReducedMotion();
      if (next === this.reducedMotion) return;
      this.reducedMotion = next;
      this.player.setReducedMotion(next);
    };
    if (typeof query.addEventListener === "function") {
      query.addEventListener("change", onChange);
      this.removeMotionListener = () =>
        query.removeEventListener("change", onChange);
    }
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  sync(container: HTMLElement | null, keys: readonly string[]): void {
    const reduced = prefersReducedMotion();
    if (reduced !== this.reducedMotion) {
      this.reducedMotion = reduced;
      this.player.setReducedMotion(reduced);
    }
    if (!container) {
      this.player.cancel();
      this.previousRects = new Map();
      this.previousKeys = [...keys];
      return;
    }
    const { groups, representatives } = rowsIn(container);
    const enabledNow = this.enabled;
    const justEnabled = enabledNow && !this.wasEnabled;
    this.wasEnabled = enabledNow;
    if (!enabledNow) {
      this.player.cancel();
      this.previousRects = this.player.measure(
        container,
        representatives,
        keys,
      ).rects;
      this.previousKeys = [...keys];
      return;
    }

    const changed = this.player.keysChanged(this.previousKeys, keys);
    const playing = changed && !justEnabled;
    const source =
      playing && this.player.active > 0
        ? this.player.retarget(container, representatives, keys).rects
        : this.previousRects;
    const { rects, edgeX } = this.player.measure(
      container,
      representatives,
      keys,
    );

    if (playing) {
      const plan = computeReflow(source, rects, {
        currentIds: keys,
        edgeX,
      });
      const steps: ReflowStep[] = [];
      for (const move of plan.moves) {
        if (move.dx === 0 && move.dy === 0) continue;
        for (const element of groups.get(move.id) ?? []) {
          if (typeof element.animate !== "function") continue;
          steps.push({
            element,
            dx: move.dx,
            dy: move.dy,
            independentTranslate: true,
          });
        }
      }
      for (const entry of plan.entries) {
        for (const element of groups.get(entry.id) ?? []) {
          if (typeof element.animate !== "function") continue;
          steps.push({ element, opacity: [0, 1] });
        }
      }
      this.player.play(steps);
    }

    this.previousRects = rects;
    this.previousKeys = [...keys];
  }

  dispose(): void {
    this.removeMotionListener?.();
    this.removeMotionListener = null;
    this.player.dispose();
  }
}
