import { useEffect, useState } from "react";
import {
  lens,
  phaseSpanLabel,
  type DocViewNode,
  type LensSnapshot,
  type OverlayRect,
} from "@workspace/editor/lens";
import { Button } from "@workspace/ui/components/ui/button";
import { resolveActiveController } from "../../shared/actions/activeEditor";
import { writeReport } from "../../shared/benchmarks/services";
import { EditorLensStructure } from "./EditorLensStructure";

const POLL_MS = 500;

/** Resolved at call time, never captured: the active pane can change while the
 *  panel stays mounted. */
function activeView() {
  return resolveActiveController()?.getView() ?? null;
}

/**
 * EditorLens view — the optional panel over the recorder (dev builds only).
 *
 * Polls instead of subscribing: a per-frame subscription would re-render this
 * panel inside the very frames under investigation. The recorder itself is
 * always-on-demand through the palette commands; this is the readable surface.
 */
export function EditorLensView() {
  const [snapshot, setSnapshot] = useState<LensSnapshot | null>(null);
  const [nodes, setNodes] = useState<readonly DocViewNode[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [rects, setRects] = useState<readonly OverlayRect[]>([]);
  const [status, setStatus] = useState("lens: idle");

  useEffect(() => {
    const tick = () => {
      // Always the ATTACHED view, never the active pane: mixing one editor's
      // counters with another's tile tree produces false findings.
      const view = lens.view();
      setSnapshot(view ? lens.snapshot(view) : lens.snapshot());
      if (!view) return;
      const docView = lens.docView(view);
      setNodes(docView.nodes);
      setTruncated(docView.truncated);
    };
    tick();
    const timer = window.setInterval(tick, POLL_MS);
    return () => window.clearInterval(timer);
  }, []);

  const handleToggle = () => {
    if (lens.isAttached()) {
      lens.replay.stop();
      lens.detach();
      setStatus("lens: off");
      return;
    }
    const view = activeView();
    if (!view) {
      setStatus("lens: no active editor");
      return;
    }
    lens.attach(view);
    lens.replay.start();
    setStatus("lens: on");
  };

  const handleReset = () => {
    lens.reset();
    setStatus("lens: window reset");
  };

  const handleMeasure = () => {
    const view = lens.view();
    if (!view) return;
    lens.flush();
    const measured = lens.overlayRects(view);
    setRects(measured);
    setStatus(`lens: ${measured.length} tiles measured`);
  };

  const handleReport = () => {
    const view = lens.view() ?? activeView();
    void (async () => {
      try {
        const path = await writeReport(
          "editor-lens.md",
          lens.formatReport(view ?? undefined),
        );
        setStatus(`report: ${path}`);
      } catch (err) {
        setStatus(`report failed: ${String(err)}`);
      }
    })();
  };

  const totals = snapshot?.totals;
  const rebuild = snapshot?.rebuild;

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-auto bg-[var(--sat-surface-1)] p-3 text-[var(--sat-text-primary)]">
      <header className="flex flex-wrap items-center gap-2">
        <h2 className="sat-type-body font-medium">EditorLens</h2>
        <span className="sat-type-compact text-[var(--sat-text-muted)]">
          {snapshot?.attached ? "attached" : "detached"} · {status}
        </span>
        <div className="ml-auto flex gap-1">
          <Button variant="outline" size="xs" onClick={handleToggle}>
            {snapshot?.attached ? "Detach" : "Attach"}
          </Button>
          <Button variant="outline" size="xs" onClick={handleReset}>
            Reset
          </Button>
          <Button variant="outline" size="xs" onClick={handleMeasure}>
            Measure
          </Button>
          <Button variant="outline" size="xs" onClick={handleReport}>
            Report
          </Button>
        </div>
      </header>

      {totals && (
        <dl className="grid grid-cols-3 gap-x-4 gap-y-1 sat-type-compact text-[var(--sat-text-secondary)]">
          <Stat label="frames" value={totals.frames} />
          <Stat label="updates" value={totals.updates} />
          <Stat label="measure updates" value={totals.measureUpdates} />
          <Stat label="doc changes" value={totals.docChanges} />
          <Stat label="widgets built" value={totals.constructs} />
          <Stat label="toDOM" value={totals.toDom} />
          <Stat label="eq hits" value={totals.eqHits} />
          <Stat label="eq misses" value={totals.eqMisses} />
          <Stat label="destroys" value={totals.destroys} />
        </dl>
      )}

      {rebuild && (
        <>
          <h3 className="sat-type-body">Rebuild signature</h3>
          <dl className="grid grid-cols-3 gap-x-4 gap-y-1 sat-type-compact text-[var(--sat-text-secondary)]">
            <Stat label="preview builds" value={rebuild.builds} />
            <Stat label="nodes visited" value={rebuild.nodesVisited} />
            <Stat label="document bytes" value={rebuild.docBytesVisited} />
            <Stat label="ranges emitted" value={rebuild.ranges} />
            <Stat label="widget ranges" value={rebuild.widgetRanges} />
            <Stat label="DOM reuse" value={ratio(rebuild.domReuse)} />
            <Stat label="identity hit rate" value={ratio(rebuild.eqHitRate)} />
          </dl>
        </>
      )}

      {snapshot && snapshot.phaseSpans.length > 0 && (
        <>
          <h3 className="sat-type-body">Diagnostic phase spans</h3>
          <p className="sat-type-compact text-[var(--sat-text-muted)]">
            Diagnostics only — not benchmark numbers.
          </p>
          <dl className="grid grid-cols-3 gap-x-4 gap-y-1 sat-type-compact text-[var(--sat-text-secondary)]">
            {snapshot.phaseSpans.slice(-12).map((span, i) => (
              <Stat
                key={`${span.frame}-${span.phase}-${i}`}
                label={`${phaseSpanLabel(span)} · ${span.frame}`}
                value={
                  span.count !== undefined
                    ? `${span.count}×`
                    : `${span.ms.toFixed(3)} ms`
                }
              />
            ))}
          </dl>
        </>
      )}

      {snapshot && snapshot.flags.length > 0 && (
        <ul className="rounded border border-[var(--sat-state-warning)] p-2 sat-type-compact text-[var(--sat-state-warning)]">
          {snapshot.flags.map((flag) => (
            <li key={flag}>{flag}</li>
          ))}
        </ul>
      )}

      <EditorLensStructure
        nodes={nodes}
        truncated={truncated}
        rects={rects}
        onMeasure={handleMeasure}
      />
    </div>
  );
}

function ratio(value: number | null): string {
  return value === null ? "n/a" : value.toFixed(3);
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <>
      <dt className="text-[var(--sat-text-muted)]">{label}</dt>
      <dd className="col-span-2 text-right tabular-nums">{value}</dd>
    </>
  );
}
