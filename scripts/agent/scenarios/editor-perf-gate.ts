/**
 * One-shot CodeMirror editor performance & DOM integrity gate using
 * `vault_fixture` + `editor_perf_gate`.
 *
 *   bun run agent:run scripts/agent/scenarios/editor-perf-gate.ts \
 *     [--preset large-markdown|heavy-widgets] [--lines 1500] [--strict-frames]
 */
import { arg, flag } from "../args";
import { check, report, waitFor } from "../checks";
import { session } from "../session";

interface EditorStatePayload {
  path: string | null;
  hasEditor: boolean;
}

interface PerfGateResult {
  scenario: string;
  path: string;
  build: string;
  budgetMs: number;
  pass: boolean;
  frames: { p50: number; p95: number; max: number; frames: number };
  lens: {
    flags: string[];
    leakedSpecs: unknown[];
  };
  domAudit: {
    ok: boolean;
    scrollOverflowPx: number;
    previewOverlaps: number;
    heightDrift: { totalDrifted: number; maxDriftPx: number };
    focusTraps: unknown[];
  };
}

const started = Date.now();
const api = await session();
const preset = arg("preset") || "large-markdown";
const lines = Number(arg("lines", "1500"));
const strictFrames = flag("strict-frames");

try {
  const seeded = await api.call<{ path: string }>("vault_fixture", {
    action: "seed",
    preset,
    lines: Number.isFinite(lines) ? lines : 1500,
    open: true,
  });

  await waitFor(
    "fixture editor mounted",
    () => api.call<EditorStatePayload>("editor_state"),
    (s) => s.path === seeded.path && s.hasEditor,
    { timeoutMs: 8_000 },
  );

  for (const scenario of ["typing-burst", "fast-scroll"] as const) {
    const res = await api.call<PerfGateResult>("editor_perf_gate", {
      scenario,
      path: seeded.path,
    });
    check(
      `${scenario}: zero widget DOM leaks`,
      res.lens.leakedSpecs.length === 0,
      JSON.stringify(res.lens.leakedSpecs),
    );
    const relevantFlags =
      scenario === "fast-scroll"
        ? res.lens.flags.filter((f) => !f.startsWith("range-churn:"))
        : res.lens.flags;
    check(
      `${scenario}: no Lens structural flags`,
      relevantFlags.length === 0,
      relevantFlags.join(", "),
    );
    check(
      `${scenario}: editor DOM audit clean`,
      res.domAudit.ok === true,
      JSON.stringify(res.domAudit),
    );
    check(
      `${scenario}: zero preview overlaps`,
      res.domAudit.previewOverlaps === 0,
      String(res.domAudit.previewOverlaps),
    );
    check(
      `${scenario}: zero horizontal scroll overflow`,
      res.domAudit.scrollOverflowPx <= 2,
      `overflowPx=${res.domAudit.scrollOverflowPx}`,
    );
    if (res.build === "bench" || strictFrames) {
      check(
        `${scenario}: p95 <= ${res.budgetMs}ms`,
        res.frames.p95 <= res.budgetMs,
        `p95=${res.frames.p95}ms (p50=${res.frames.p50}ms, max=${res.frames.max}ms)`,
      );
    } else {
      console.log(
        `[${scenario}] frames p50=${res.frames.p50}ms p95=${res.frames.p95}ms max=${res.frames.max}ms (dev build: structural checks enforced)`,
      );
    }
  }
} finally {
  await api.call("vault_fixture", { action: "cleanup" }).catch(() => undefined);
}

process.exitCode = report("editor.perf-gate", Date.now() - started);
