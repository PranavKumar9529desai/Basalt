/**
 * Lens report — a dump a developer can grep, not a dashboard.
 *
 * Structural numbers stay comparable across machines and dev/prod builds.
 * Phase spans below are labelled diagnostics with wall-time readings; they
 * are not benchmark statistics or verdicts. Benchmark timing lives elsewhere.
 */
import type { LensPhaseSpan, LensSnapshot, WidgetEvent } from "./types";
import type { DocViewNode } from "./docview";

export function phaseSpanLabel(span: LensPhaseSpan): string {
  if (!span.site) return span.label;
  return `${span.label.replace(" (diagnostic)", "")} @ ${span.site} (diagnostic)`;
}

export function formatLensReport(
  snapshot: LensSnapshot,
  docView?: readonly DocViewNode[],
): string {
  const t = snapshot.totals;
  const lines: string[] = [];
  lines.push("# EditorLens snapshot", "");
  lines.push(`- attached: ${snapshot.attached}`);
  lines.push(`- frames sampled: ${t.frames}`);
  lines.push(`- dispatch updates: ${t.updates} (transactions ${t.transactions})`);
  lines.push(`- measure-phase updates: ${t.measureUpdates}`);
  lines.push(`- doc changes: ${t.docChanges}`);
  lines.push("");

  lines.push("## Widgets", "");
  lines.push(
    "| stage | count |\n| --- | --- |\n" +
      `| construct | ${t.constructs} |\n` +
      `| toDOM | ${t.toDom} |\n` +
      `| updateDOM | ${t.domUpdates} |\n` +
      `| destroy | ${t.destroys} |\n` +
      `| eq hit | ${t.eqHits} |\n` +
      `| eq miss | ${t.eqMisses} |`,
  );
  lines.push("");

  const bySpec = new Map<
    string,
    { constructs: number; toDom: number; misses: number; avgToDomMs: number }
  >();
  for (const event of snapshot.widgetEvents) {
    let row = bySpec.get(event.specId);
    if (!row) {
      row = { constructs: 0, toDom: 0, misses: 0, avgToDomMs: 0 };
      bySpec.set(event.specId, row);
    }
    if (event.kind === "construct") row.constructs += 1;
    else if (event.kind === "toDom") row.toDom += 1;
    else if (event.kind === "eqMiss") row.misses += 1;
  }
  const summaries = new Map(snapshot.specSummary.map((row) => [row.specId, row]));
  if (bySpec.size > 0) {
    lines.push(
      "| spec | constructs | toDOM | eq misses | avg toDOM ms |",
      "| --- | --- | --- | --- | --- |",
    );
    for (const [spec, row] of bySpec) {
      const avg = summaries.get(spec)?.avgToDomMs ?? 0;
      lines.push(
        `| ${spec} | ${row.constructs} | ${row.toDom} | ${row.misses} | ${avg.toFixed(3)} |`,
      );
    }
    lines.push("");
  }

  const r = snapshot.rebuild;
  const ratio = (value: number | null) =>
    value === null ? "n/a" : value.toFixed(3);
  lines.push("## Rebuild signature", "");
  lines.push(
    "| measure | value |\n| --- | --- |\n" +
      `| preview builds | ${r.builds} |\n` +
      `| nodes visited | ${r.nodesVisited} |\n` +
      `| document bytes | ${r.docBytesVisited} |\n` +
      `| ranges emitted | ${r.ranges} |\n` +
      `| widget-bearing ranges | ${r.widgetRanges} |\n` +
      `| DOM reuse | ${ratio(r.domReuse)} |\n` +
      `| identity hit rate | ${ratio(r.eqHitRate)} |`,
  );
  lines.push("");

  if (snapshot.internals) {
    const internals = snapshot.internals;
    lines.push("## Private CM state", "");
    lines.push(
      "| reading | value |\n| --- | --- |\n" +
        `| height samples | ${internals.heightSamples} |\n` +
        `| crashed view plugins | ${internals.crashedPlugins} |\n` +
        `| preview ranges | ${internals.decorationRanges} |`,
    );
    lines.push("");
  }

  lines.push("## Measure requests by site", "");
  lines.push("| site | count |", "| --- | --- |");
  for (const [site, count] of Object.entries(snapshot.measures)) {
    lines.push(`| ${site} | ${count} |`);
  }
  lines.push("");

  lines.push("## Diagnostic phase spans", "");
  lines.push("Diagnostics only — never benchmark samples.", "");
  lines.push("| label | frame | ms | count |\n| --- | --- | --- | --- |");
  for (const span of snapshot.phaseSpans.slice(-20)) {
    lines.push(
      `| ${phaseSpanLabel(span)} | ${span.frame} | ${span.ms.toFixed(3)} | ${span.count ?? ""} |`,
    );
  }
  lines.push("");

  lines.push("## Signals", "");
  if (snapshot.flags.length === 0) lines.push("- none");
  for (const flag of snapshot.flags) lines.push(`- ${flag}`);
  lines.push("");

  if (docView && docView.length > 0) {
    const kinds = new Map<string, number>();
    for (const node of docView) {
      kinds.set(node.kind, (kinds.get(node.kind) ?? 0) + 1);
    }
    lines.push("## Rendered tiles (CM docView)", "");
    lines.push("| tile | count |", "| --- | --- |");
    for (const [kind, count] of kinds) lines.push(`| ${kind} | ${count} |`);
    lines.push("");
  }

  const recent = snapshot.widgetEvents.slice(-20).reverse();
  if (recent.length > 0) {
    lines.push("## Most recent widget events", "");
    lines.push("| frame | kind | spec | from |", "| --- | --- | --- | --- |");
    for (const event of recent) {
      lines.push(formatEvent(event));
    }
    lines.push("");
  }

  return lines.join("\n");
}

function formatEvent(event: WidgetEvent): string {
  return `| ${event.frame} | ${event.kind} | ${event.specId} | ${event.from} |`;
}
