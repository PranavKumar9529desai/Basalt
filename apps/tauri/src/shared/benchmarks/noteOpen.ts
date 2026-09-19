/**
 * note-open — the app's headline latency metric: how fast a markdown file
 * loads into the editor. The full path a user feels on every file click:
 * read_document IPC → Rust parse → editor mount → CM setDoc → first painted
 * frame.
 *
 * WHY its own surface (not search.open-cold): the search surface creates the
 * fixture file INSIDE the timed window, so its open-cold row folds in the
 * vault write; the editor-typing surface is CM-only (no IPC, no parse, no
 * mount). note-open materializes each tier's file ONCE (tier-lifetime via
 * writeFixtureFile) and then times only the open — the honest number.
 *
 * Lives in shared/ because it wires features/editor + features/tabs together
 * (the active-editor authority is shared/activeEditor.ts), same as the
 * editor-typing body. Tiers are real-note sizes; 1MB is pathological and
 * gated to the representative prod bench bin.
 *
 * Target: open-cold paint p95 < 150ms (Obsidian-class; recorded in
 * docs/performance-baseline.md).
 */
import type { SurfaceSpec } from "@workspace/benchmarks";
import { getActiveView } from "../commands/editorCommands";

export interface NoteOpenFixture {
  size: number;
  name: string;
  path?: string;
}

const nextPaint = (): Promise<void> => {
  const { promise, resolve } = Promise.withResolvers<void>();
  requestAnimationFrame(() => resolve());
  return promise;
};

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Deterministic markdown of EXACTLY `size` bytes (ASCII → chars = bytes),
 *  shaped like a real note (heading + dense paragraphs). */
export function noteContent(size: number): string {
  const sentence = "The quick brown fox jumps over the lazy dog. ";
  const paragraph = `# Basalt benchmark note\n\n${sentence.repeat(Math.ceil(size / sentence.length) + 4)}\n\n`;
  let out = paragraph.slice(0, Math.max(0, size));
  if (out.length < size) out += "x".repeat(size - out.length);
  return out;
}

export const noteOpenBenchSpec: SurfaceSpec<unknown, NoteOpenFixture> = {
  // Dev smoke: 2 measured reps; prod keeps 8.
  reps: import.meta.env.DEV ? 2 : undefined,
  mount: async (h, fixture) => {
    const f = fixture as NoteOpenFixture;
    // Materialize the file once per tier (rep 0, a warmup rep): the write is
    // tier-lifetime (kernel never deletes between reps) so every measured rep
    // cold-opens the same EXISTING file — write cost stays out of the window.
    if (!f.path) {
      f.path = await h.writeFixtureFile(f.name, noteContent(f.size));
    }
    await h.openStored(f.path, { leafType: "markdown", title: f.name });
    const deadline = performance.now() + Math.max(10_000, f.size / 256);
    while (performance.now() < deadline) {
      const view = getActiveView();
      if (view && view.state.doc.toString().length >= f.size) {
        await nextPaint();
        return {};
      }
      await sleep(20);
    }
    throw new Error(`editor did not load ${f.size}B note in time`);
  },

  unmount: async () => {
    // Kernel closes the fixture tab; the file (a writeFixtureFile resource)
    // is deleted once per tier.
  },

  tiers: [
    { id: "1KB", build: async () => ({ size: 1024, name: "bench-note-1kb.md" }) },
    { id: "10KB", build: async () => ({ size: 10 * 1024, name: "bench-note-10kb.md" }) },
    { id: "100KB", build: async () => ({ size: 100 * 1024, name: "bench-note-100kb.md" }) },
    // Pathological (real notes sit in the KBs); representative prod bin only.
    ...(import.meta.env.DEV
      ? []
      : [{ id: "1MB", build: async () => ({ size: 1024 * 1024, name: "bench-note-1mb.md" }) }]),
  ],

  phases: [
    { kind: "mount", id: "open-cold", note: "read IPC + parse + mount + CM setDoc + first paint" },
  ],
};