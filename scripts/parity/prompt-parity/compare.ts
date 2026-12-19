/**
 * Compare two prompt-parity captures: metadata, dimensions, PNG pixels/SSIM
 * and a human-readable failure report. Exit code 1 on any failed state.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { diffPngFiles, type DiffMetrics } from "../diff";
import {
  DEFAULT_MAX_CHANGED_PCT,
  DEFAULT_MIN_SSIM,
  DIFF_TOLERANCE,
  readManifest,
  stateImagePath,
  type StateManifest,
} from "./manifest";

export interface CompareOptions {
  baseline: string;
  candidate: string;
  outDir: string;
  minSsim?: number;
  maxChangedPct?: number;
  tolerance?: number;
}

export interface StateCompareReport {
  state: string;
  status: "pass" | "fail";
  reasons: string[];
  baselineImage: string | null;
  candidateImage: string | null;
  baselineMeta: Pick<
    StateManifest,
    | "selector"
    | "viewport"
    | "scale"
    | "margin"
    | "theme"
    | "reducedMotion"
    | "query"
    | "rowCount"
    | "selectedIndex"
    | "activeDescendant"
    | "scrollTop"
  > | null;
  candidateMeta: StateCompareReport["baselineMeta"];
  metrics: (DiffMetrics & { baselineWidth: number; baselineHeight: number }) | null;
}

export interface CompareReport {
  schema: 1;
  tool: "prompt-parity-compare";
  generatedAt: string;
  baseline: {
    dir: string;
    tag: string;
    gitHead: string;
    vaultSha256: string;
    binaryBuiltAt: string | null;
  };
  candidate: CompareReport["baseline"];
  thresholds: { minSsim: number; maxChangedPct: number; tolerance: number };
  summary: {
    states: number;
    passed: number;
    failed: number;
    overallFailures: string[];
  };
  states: StateCompareReport[];
}

function metaSubset(state: StateManifest): NonNullable<StateCompareReport["baselineMeta"]> {
  return {
    selector: state.selector,
    viewport: state.viewport,
    scale: state.scale,
    margin: state.margin,
    theme: state.theme,
    reducedMotion: state.reducedMotion,
    query: state.query,
    rowCount: state.rowCount,
    selectedIndex: state.selectedIndex,
    activeDescendant: state.activeDescendant,
    scrollTop: state.scrollTop,
  };
}

function readPngSize(file: string): { width: number; height: number } | null {
  if (!existsSync(file)) return null;
  const bytes = readFileSync(file);
  if (
    bytes.length < 24 ||
    bytes[0] !== 137 ||
    bytes[1] !== 80 ||
    bytes[2] !== 78 ||
    bytes[3] !== 71
  ) {
    return null;
  }
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

function metadataMismatches(
  baseline: StateManifest,
  candidate: StateManifest,
): string[] {
  const mismatches: string[] = [];
  const compareKeys: Array<keyof ReturnType<typeof metaSubset>> = [
    "selector",
    "scale",
    "margin",
    "theme",
    "reducedMotion",
    "query",
    "rowCount",
    "selectedIndex",
    "activeDescendant",
    "scrollTop",
  ];
  for (const key of compareKeys) {
    const a = baseline[key];
    const b = candidate[key];
    if (JSON.stringify(a) !== JSON.stringify(b)) {
      mismatches.push(`metadata ${key}: baseline=${JSON.stringify(a)} candidate=${JSON.stringify(b)}`);
    }
  }
  if (
    baseline.viewport.width !== candidate.viewport.width ||
    baseline.viewport.height !== candidate.viewport.height
  ) {
    mismatches.push(
      `metadata viewport: baseline=${baseline.viewport.width}x${baseline.viewport.height} ` +
        `candidate=${candidate.viewport.width}x${candidate.viewport.height}`,
    );
  }
  return mismatches;
}

export function compareCaptures(options: CompareOptions): {
  report: CompareReport;
  reportJsonPath: string;
  reportMarkdownPath: string;
  exitCode: number;
} {
  const baselineDir = path.resolve(options.baseline);
  const candidateDir = path.resolve(options.candidate);
  const baseline = readManifest(baselineDir);
  const candidate = readManifest(candidateDir);
  const outDir = path.resolve(options.outDir);
  mkdirSync(outDir, { recursive: true });

  const thresholds = {
    minSsim: options.minSsim ?? baseline.thresholds.minSsim ?? DEFAULT_MIN_SSIM,
    maxChangedPct:
      options.maxChangedPct ?? baseline.thresholds.maxChangedPct ?? DEFAULT_MAX_CHANGED_PCT,
    tolerance: options.tolerance ?? DIFF_TOLERANCE,
  };

  const overallFailures: string[] = [];
  if (baseline.env.vault.sha256 !== candidate.env.vault.sha256) {
    overallFailures.push(
      `vault fingerprint mismatch: baseline=${baseline.env.vault.sha256} candidate=${candidate.env.vault.sha256}`,
    );
  }
  if (baseline.env.vault.fileCount !== candidate.env.vault.fileCount) {
    overallFailures.push(
      `vault file count mismatch: baseline=${baseline.env.vault.fileCount} candidate=${candidate.env.vault.fileCount}`,
    );
  }
  if (baseline.env.binaryMeta.viteBench !== true || candidate.env.binaryMeta.viteBench !== true) {
    overallFailures.push("one of the captures is not from a VITE_BENCH=1 binary");
  }
  if (baseline.calibration || candidate.calibration) {
    overallFailures.push(
      "calibration capture (--calibrate-css) cannot be used as a baseline or candidate",
    );
  }
  for (const [label, manifest] of [
    ["baseline", baseline],
    ["candidate", candidate],
  ] as const) {
    const binaryHead = manifest.env.binaryMeta.gitHead;
    if (typeof binaryHead !== "string" || binaryHead !== manifest.env.gitHead) {
      overallFailures.push(
        `${label} binary provenance mismatch: bench-meta gitHead=` +
          `${JSON.stringify(binaryHead)} source gitHead=${JSON.stringify(manifest.env.gitHead)}`,
      );
    }
  }
  if (baseline.env.seed && candidate.env.seed) {
    if (JSON.stringify(baseline.env.seed) !== JSON.stringify(candidate.env.seed)) {
      overallFailures.push("seed fixture mismatch between baseline and candidate manifests");
    }
  }
  if (
    baseline.env.pointer &&
    candidate.env.pointer &&
    JSON.stringify(baseline.env.pointer) !== JSON.stringify(candidate.env.pointer)
  ) {
    overallFailures.push("pointer pin mismatch between baseline and candidate manifests");
  }

  const baselineByName = new Map(baseline.states.map((state) => [state.name, state]));
  const candidateByName = new Map(candidate.states.map((state) => [state.name, state]));
  const stateOrder = [
    ...baseline.states.map((state) => state.name),
    ...candidate.states
      .map((state) => state.name)
      .filter((name) => !baselineByName.has(name)),
  ];
  const states: StateCompareReport[] = [];
  const stateNames = new Set<string>();

  for (const name of stateOrder) {
    if (stateNames.has(name)) {
      overallFailures.push(`duplicate state name in manifests: ${name}`);
      continue;
    }
    stateNames.add(name);
    const baseState = baselineByName.get(name) ?? null;
    const candState = candidateByName.get(name) ?? null;
    if (!baseState) {
      states.push({
        state: name,
        status: "fail",
        reasons: ["unexpected state in candidate (not present in baseline)"],
        baselineImage: null,
        candidateImage: candState
          ? stateImagePath(candidateDir, candState)
          : null,
        baselineMeta: null,
        candidateMeta: candState ? metaSubset(candState) : null,
        metrics: null,
      });
      continue;
    }
    if (!candState) {
      states.push({
        state: name,
        status: "fail",
        reasons: ["missing state in candidate"],
        baselineImage: stateImagePath(baselineDir, baseState),
        candidateImage: null,
        baselineMeta: metaSubset(baseState),
        candidateMeta: null,
        metrics: null,
      });
      continue;
    }

    const reasons = metadataMismatches(baseState, candState);
    const basePath = stateImagePath(baselineDir, baseState);
    const candPath = stateImagePath(candidateDir, candState);
    let metrics: StateCompareReport["metrics"] = null;

    if (!existsSync(basePath)) reasons.push(`baseline image missing: ${basePath}`);
    if (!existsSync(candPath)) reasons.push(`candidate image missing: ${candPath}`);
    if (existsSync(basePath) && existsSync(candPath)) {
      const baseSize = readPngSize(basePath);
      const candSize = readPngSize(candPath);
      if (!baseSize) reasons.push(`baseline image is not a readable PNG: ${basePath}`);
      if (!candSize) reasons.push(`candidate image is not a readable PNG: ${candPath}`);
      if (baseSize && candSize) {
        if (baseSize.width !== candSize.width || baseSize.height !== candSize.height) {
          reasons.push(
            `dimension mismatch: baseline=${baseSize.width}x${baseSize.height} ` +
              `candidate=${candSize.width}x${candSize.height}`,
          );
        } else {
          try {
            const diff = diffPngFiles(basePath, candPath, thresholds.tolerance);
            metrics = {
              ...diff,
              baselineWidth: baseSize.width,
              baselineHeight: baseSize.height,
            };
            if (diff.ssim < thresholds.minSsim) {
              reasons.push(
                `ssim ${diff.ssim.toFixed(6)} < ${thresholds.minSsim.toFixed(6)}`,
              );
            }
            if (diff.changedPct > thresholds.maxChangedPct) {
              reasons.push(
                `changedPct ${diff.changedPct.toFixed(4)}% > ${thresholds.maxChangedPct.toFixed(4)}%`,
              );
            }
          } catch (error) {
            reasons.push(
              `diff failed: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
        }
      }
    }

    states.push({
      state: name,
      status: reasons.length === 0 ? "pass" : "fail",
      reasons,
      baselineImage: basePath,
      candidateImage: candPath,
      baselineMeta: metaSubset(baseState),
      candidateMeta: metaSubset(candState),
      metrics,
    });
  }

  const failedStates = states.filter((state) => state.status === "fail").length;
  const report: CompareReport = {
    schema: 1,
    tool: "prompt-parity-compare",
    generatedAt: new Date().toISOString(),
    baseline: {
      dir: baselineDir,
      tag: baseline.tag,
      gitHead: baseline.env.gitHead,
      vaultSha256: baseline.env.vault.sha256,
      binaryBuiltAt: baseline.env.binaryMeta.builtAt ?? null,
    },
    candidate: {
      dir: candidateDir,
      tag: candidate.tag,
      gitHead: candidate.env.gitHead,
      vaultSha256: candidate.env.vault.sha256,
      binaryBuiltAt: candidate.env.binaryMeta.builtAt ?? null,
    },
    thresholds,
    summary: {
      states: states.length,
      passed: states.length - failedStates,
      failed: failedStates,
      overallFailures,
    },
    states,
  };

  const reportJsonPath = path.join(outDir, "report.json");
  const reportMarkdownPath = path.join(outDir, "report.md");
  writeFileSync(reportJsonPath, `${JSON.stringify(report, null, 2)}\n`);
  writeFileSync(reportMarkdownPath, renderMarkdown(report));

  const exitCode =
    failedStates > 0 || overallFailures.length > 0 || states.length === 0 ? 1 : 0;
  return { report, reportJsonPath, reportMarkdownPath, exitCode };
}

export function renderMarkdown(report: CompareReport): string {
  const lines: string[] = [];
  lines.push("# Prompt parity comparison");
  lines.push("");
  lines.push(`- Baseline: \`${report.baseline.tag}\` (${report.baseline.gitHead.slice(0, 12)}) — \`${report.baseline.dir}\``);
  lines.push(`- Candidate: \`${report.candidate.tag}\` (${report.candidate.gitHead.slice(0, 12)}) — \`${report.candidate.dir}\``);
  lines.push(`- Vault SHA-256: \`${report.baseline.vaultSha256}\``);
  lines.push(
    `- Thresholds: SSIM ≥ ${report.thresholds.minSsim}, changed pixels ≤ ${report.thresholds.maxChangedPct}%, pixel tolerance ${report.thresholds.tolerance}`,
  );
  lines.push(`- States: ${report.summary.passed}/${report.summary.states} passed, ${report.summary.failed} failed`);
  if (report.summary.overallFailures.length > 0) {
    lines.push("", "## Overall failures", "");
    for (const failure of report.summary.overallFailures) lines.push(`- ${failure}`);
  }
  lines.push(
    "",
    "| State | Status | SSIM | Changed % | Changed px | Max err | Size | Reasons |",
    "| --- | --- | ---: | ---: | ---: | ---: | --- | --- |",
  );
  for (const state of report.states) {
    const m = state.metrics;
    const size = m ? `${m.baselineWidth}x${m.baselineHeight}` : "—";
    lines.push(
      `| ${state.state} | ${state.status === "pass" ? "PASS" : "FAIL"} | ${
        m ? m.ssim.toFixed(6) : "—"
      } | ${m ? m.changedPct.toFixed(4) : "—"} | ${
        m ? String(m.changedPixels) : "—"
      } | ${m ? String(m.maxAbsError) : "—"} | ${size} | ${
        state.reasons.length > 0 ? state.reasons.join("; ").replace(/\|/g, "\\|") : "—"
      } |`,
    );
  }
  const failed = report.states.filter((state) => state.status === "fail");
  if (failed.length > 0) {
    lines.push("", "## Failures", "");
    for (const state of failed) {
      lines.push(`### ${state.state}`, "");
      for (const reason of state.reasons) lines.push(`- ${reason}`);
      if (state.baselineImage) lines.push(`- Baseline image: \`${state.baselineImage}\``);
      if (state.candidateImage) lines.push(`- Candidate image: \`${state.candidateImage}\``);
      if (state.metrics) {
        lines.push(
          `- Metrics: SSIM ${state.metrics.ssim.toFixed(6)}, changed ${state.metrics.changedPct.toFixed(4)}% (${state.metrics.changedPixels} px), MAE ${state.metrics.meanAbsError.toFixed(3)}, p95 ${state.metrics.p95AbsError}, max ${state.metrics.maxAbsError}`,
        );
      }
      lines.push("");
    }
  }
  return `${lines.join("\n")}\n`;
}
