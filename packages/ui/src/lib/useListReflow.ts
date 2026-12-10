import type { RefObject } from "react";
import { useLayoutEffect, useRef } from "react";
import { computeReflow, type RectMap } from "../components/tabs/reflow/geometry";
import { useReducedMotion } from "./reducedMotion";
import { ReflowPlayer, type ReflowStep } from "./reflowPlayer";

const ROW_ATTRIBUTE = "data-reflow-key";

interface RowGroups {
  /** Every element carrying each key. A key may repeat (e.g. one table
   *  column spans a header cell plus one body cell per row). */
  groups: Map<string, HTMLElement[]>;
  /** First element per key, used for measurement. */
  representatives: Map<string, HTMLElement>;
}

function rowsIn(container: HTMLElement): RowGroups {
  const groups = new Map<string, HTMLElement[]>();
  const representatives = new Map<string, HTMLElement>();
  for (const row of container.querySelectorAll<HTMLElement>(`[${ROW_ATTRIBUTE}]`)) {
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

/**
 * One reflow beat for a keyed virtual list. Rows opt in with `data-reflow-key`;
 * nothing is returned and no caller state is needed.
 */
export function useListReflow(
  containerRef: RefObject<HTMLElement | null>,
  keys: readonly string[],
  enabled = true,
): void {
  const reducedMotion = useReducedMotion();
  const playerRef = useRef<ReflowPlayer | null>(null);
  playerRef.current ??= new ReflowPlayer(reducedMotion);
  const player = playerRef.current;
  const previousRects = useRef<RectMap>(new Map());
  const previousKeys = useRef<readonly string[]>([]);
  const keysRef = useRef(keys);
  keysRef.current = keys;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const wasEnabled = useRef(false);

  useLayoutEffect(() => {
    player.setReducedMotion(reducedMotion);
  }, [player, reducedMotion]);

  // Keyed by value: a fresh array with the same keys is not a new beat.
  const sequenceKey = keys.join("\u0000");

  useLayoutEffect(() => {
    const container = containerRef.current;
    const currentKeys = keysRef.current;
    if (!container) {
      player.cancel();
      previousRects.current = new Map();
      previousKeys.current = [...currentKeys];
      return;
    }

    const { groups, representatives } = rowsIn(container);
    const enabledNow = enabledRef.current;
    const justEnabled = enabledNow && !wasEnabled.current;
    wasEnabled.current = enabledNow;
    if (!enabledNow) {
      player.cancel();
      previousRects.current = player.measure(container, representatives, currentKeys).rects;
      previousKeys.current = [...currentKeys];
      return;
    }

    const changed = player.keysChanged(previousKeys.current, currentKeys);
    const playing = changed && !justEnabled;
    const source = playing && player.active > 0
      ? player.retarget(container, representatives, currentKeys).rects
      : previousRects.current;
    const { rects, edgeX } = player.measure(container, representatives, currentKeys);

    if (playing) {
      const plan = computeReflow(source, rects, { currentIds: currentKeys, edgeX });
      const steps: ReflowStep[] = [];
      for (const move of plan.moves) {
        if (move.dx === 0 && move.dy === 0) continue;
        for (const element of groups.get(move.id) ?? []) {
          if (typeof element.animate !== "function") continue;
          steps.push({ element, dx: move.dx, dy: move.dy, independentTranslate: true });
        }
      }
      for (const entry of plan.entries) {
        for (const element of groups.get(entry.id) ?? []) {
          if (typeof element.animate !== "function") continue;
          steps.push({ element, opacity: [0, 1] });
        }
      }
      player.play(steps);
    }

    previousRects.current = rects;
    previousKeys.current = [...currentKeys];
  }, [containerRef, sequenceKey, reducedMotion, enabled, player]);

  useLayoutEffect(
    () => () => {
      player.dispose();
    },
    [player],
  );
}
