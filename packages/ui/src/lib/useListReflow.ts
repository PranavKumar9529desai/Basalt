import type { RefObject } from "react";
import { useLayoutEffect, useRef } from "react";
import {
  createListReflowTracker,
  runListReflowBeat,
} from "./listReflow";
import { useReducedMotion } from "./reducedMotion";
import { ReflowPlayer } from "./reflowPlayer";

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
  const trackerRef = useRef(createListReflowTracker());
  const keysRef = useRef(keys);
  keysRef.current = keys;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  useLayoutEffect(() => {
    player.setReducedMotion(reducedMotion);
  }, [player, reducedMotion]);

  // Keyed by value: a fresh array with the same keys is not a new beat.
  const sequenceKey = keys.join("\u0000");

  useLayoutEffect(() => {
    runListReflowBeat(
      player,
      trackerRef.current,
      containerRef.current,
      keysRef.current,
      enabledRef.current,
    );
  }, [containerRef, sequenceKey, reducedMotion, enabled, player]);

  useLayoutEffect(
    () => () => {
      player.dispose();
    },
    [player],
  );
}
