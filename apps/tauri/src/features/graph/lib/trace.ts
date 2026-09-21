import { invoke } from "@tauri-apps/api/core";

interface TraceMark {
  label: string;
  t: number;
}

const marks: TraceMark[] = [];
const coldOpenRows: string[] = [];
const panRows: string[] = [];
const zoomRows: string[] = [];
const dragRows: string[] = [];

let enabled = import.meta.env.DEV;

export const graphTrace = {
  enable(): void {
    enabled = true;
  },
  reset(): void {
    marks.length = 0;
  },
  mark(label: string): void {
    if (enabled) marks.push({ label, t: performance.now() });
  },
  recordColdOpen(row: string): void {
    if (enabled) coldOpenRows.push(row);
  },
  recordPan(row: string): void {
    if (enabled) panRows.push(row);
  },
  recordZoom(row: string): void {
    if (enabled) zoomRows.push(row);
  },
  recordDrag(row: string): void {
    if (enabled) dragRows.push(row);
  },
  drain(): TraceMark[] {
    const m = [...marks];
    marks.length = 0;
    return m;
  },
};

export async function writeGraphTraceReport(): Promise<void> {
  const md = [
    "# Graph — stage decomposition & bottleneck telemetry",
    "",
    `- timestamp: ${new Date().toISOString()}`,
    `- ua: ${navigator.userAgent}`,
    "- vault: 25k notes fixture",
    "",
    "## 1. Cold Open (mount) Stage Decomposition",
    "",
    "| rep | stages (cumulative ms from mount-start) |",
    "|---|---|",
    ...(coldOpenRows.length > 0
      ? coldOpenRows
      : ["| - | no cold-open rows recorded |"]),
    "",
    "## 2. Pan Interaction Telemetry (Target: 16.67ms 60 FPS — paint measured in bench-graph.md)",
    "",
    "| rep | dispatchMs | edgeMs | nodeMs | arrowMs | nodes | edges | notes |",
    "|---|---|---|---|---|---|---|---|",
    ...(panRows.length > 0
      ? panRows
      : ["| - | - | - | - | - | - | - | no pan rows recorded |"]),
    "",
    "## 3. Zoom Interaction Telemetry (Target: 16.67ms 60 FPS — paint measured in bench-graph.md)",
    "",
    "| rep | dispatchMs | edgeMs | nodeMs | arrowMs | nodes | edges | notes |",
    "|---|---|---|---|---|---|---|---|",
    ...(zoomRows.length > 0
      ? zoomRows
      : ["| - | - | - | - | - | - | - | no zoom rows recorded |"]),
    "",
    "## 4. Drag & GPU Pick Telemetry",
    "",
    "| rep | pickNodeMs | pickedNodeId | pinDispatchMs | workerRoundTripMs | totalMs |",
    "|---|---|---|---|---|---|",
    ...(dragRows.length > 0
      ? dragRows
      : ["| - | - | - | - | - | - | no drag rows recorded |"]),
    "",
  ].join("\n");

  await invoke("write_dev_report", {
    fileName: "graph-trace.md",
    contents: md,
  }).catch((err) => {
    console.error("[graphTrace] failed to write graph-trace.md:", err);
  });
}
