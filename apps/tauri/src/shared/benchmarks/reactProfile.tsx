/**
 * renderProbe — the app-layer render-commit probe seam.
 *
 * Wraps any React subtree; under DEV/__VITE_BENCH__ it mounts a
 * `<Profiler onRender>` whose samples drain into renderMeasure (pure,
 * packages/benchmarks). The probe itself is neutral — the id is the caller's
 * choice and the drain is a no-op unless a renderMeasure window is open — so
 * any future bench or diagnosis can wrap regions at will.
 *
 * Mount as DISJOINT SIBLING probes with distinct ids (never nested): a nested
 * Profiler fires as a subset of its ancestor's commit, so summing regions
 * would double-count. Plain prod passes children straight through — zero
 * overhead, no Profiler mounted.
 */
import { type ComponentProps, Profiler, type ReactNode } from "react";
import { renderMeasure } from "@workspace/benchmarks";

type ProfilerOnRender = ComponentProps<typeof Profiler>["onRender"];

const drainRender: ProfilerOnRender = (
  id,
  _phase,
  actualDuration,
  _baseDuration,
  startTime,
  commitTime,
) => {
  renderMeasure.sample({ id, actualDuration, startTime, commitTime });
};

export function RenderProbe({ id, children }: { id: string; children: ReactNode }) {
  if (!import.meta.env.DEV && !__VITE_BENCH__) return <>{children}</>;
  return (
    <Profiler id={id} onRender={drainRender}>
      {children}
    </Profiler>
  );
}