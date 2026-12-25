/**
 * Per-frame snapshot of the probe surface: input identity, list geometry, row
 * positions and React counters. Probe-owned reads go through the observation's
 * self-read guard, keeping them out of the product read count.
 */
import { createHostDevBridge, type HostDevBridge } from "../../dev";
import type { ReactProbeStats } from "../../perf/reactCommitProbe";
import type { ObservationProbe } from "./probe-observe";
import { motionRow, runningAnimations } from "./probe-reflow";
import { ROW_SELECTOR, listFor } from "./probe-surfaces";

const inputIds = new Map<HTMLInputElement, number>();
let nextInputId = 1;

export interface Snapshot {
  commits: number | null;
  mounts: number | null;
  valueLength: number | null;
  inputId: number | null;
  listClientWidth: number | null;
  listClientHeight: number | null;
  listScrollHeight: number | null;
  listTop: number | null;
  listScrollTop: number | null;
  rowTops: number[];
  rowKeys: string[];
  rowCount: number | null;
  activeAnimations: number;
  rowAnimations: number[];
}

function identity(element: HTMLInputElement): number {
  const known = inputIds.get(element);
  if (known !== undefined) return known;
  const id = nextInputId++;
  inputIds.set(element, id);
  return id;
}

interface ReactProbeHandleLike {
  stats: () => ReactProbeStats;
}

export function nowReact(
  bridge: HostDevBridge = createHostDevBridge(),
): { commits: number; mounts: number } | null {
  const probe = bridge.getReactProbe<ReactProbeHandleLike>();
  if (!probe) return null;
  const stats = probe.stats();
  return { commits: stats.commits, mounts: stats.mounts };
}

/** One frame's evidence. The two-frame step compares this twice. */
export function snapshot(
  surfaceId: string,
  surfaceInput: HTMLInputElement | null,
  observation: ObservationProbe,
): Snapshot {
  return observation.withSelfReads(() => {
    const list = listFor(surfaceId, surfaceInput);
    // Listbox options and treeitems are the row contracts; `list.children` is the
    // sizing spacer, which would hide every row shift.
    const options = list
      ? Array.from(
          list.querySelectorAll<HTMLElement>(
            surfaceId === "context-menu"
              ? ':scope > [role="menuitem"]'
              : ROW_SELECTOR,
          ),
        )
      : [];
    const rows = options.slice(0, 3);
    const react = nowReact();
    return {
      commits: react ? react.commits : null,
      mounts: react ? react.mounts : null,
      valueLength: surfaceInput ? surfaceInput.value.length : null,
      inputId: surfaceInput ? identity(surfaceInput) : null,
      listClientWidth: list ? list.clientWidth : null,
      listClientHeight: list ? list.clientHeight : null,
      listScrollHeight: list ? list.scrollHeight : null,
      listTop: list ? Math.round(list.getBoundingClientRect().top * 10) / 10 : null,
      listScrollTop: list ? Math.round(list.scrollTop * 10) / 10 : null,
      rowTops: rows.map((row) => Math.round(row.getBoundingClientRect().top)),
      rowKeys: rows.map(
        (row) =>
          row.getAttribute("aria-label") ||
          row.getAttribute("data-index") ||
          (row.textContent ?? "").trim().slice(0, 24),
      ),
      rowCount: list ? options.length : null,
      activeAnimations: options.reduce(
        (total, row) => total + runningAnimations(motionRow(row)),
        0,
      ),
      rowAnimations: rows.map((row) => runningAnimations(motionRow(row))),
    };
  });
}
