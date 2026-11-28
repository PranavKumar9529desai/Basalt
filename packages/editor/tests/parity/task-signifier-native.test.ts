/**
 * Contract gate between the TS schema and the native task model
 * (`crates/basalt-types/src/task.rs`). The native constants are the expected
 * values; this probe reads them from the source at the boundary instead of
 * keeping a second copy of the emoji table in the editor.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { TASK_SIGNIFIER_SCHEMA } from "../../src/input/task-signifier-schema";

const NATIVE_SOURCES = [
  "crates/basalt-types/src/task.rs",
  "crates/basalt-task/src/signifiers.rs",
] as const;
const repoRoot = [process.cwd(), resolve(process.cwd(), "..")].find((dir) =>
  NATIVE_SOURCES.every((file) => existsSync(resolve(dir, file))),
);
if (!repoRoot) throw new Error("cannot locate the native task model");
const [nativeSource, nativeSignifiersSource] = NATIVE_SOURCES.map((file) =>
  readFileSync(resolve(repoRoot, file), "utf-8"),
);

interface ParitySchema {
  readonly statuses: ReadonlyArray<{
    name: string;
    chars: ReadonlyArray<string>;
  }>;
  readonly priorities: ReadonlyArray<{ name: string; emoji: string }>;
  readonly dates: ReadonlyArray<{ field: string; emoji: string }>;
  readonly recurrence: string;
}

/** Native constant name for a schema row — names only, no values. */
const PRIORITY_CONST: Record<string, string> = {
  highest: "PRIORITY_HIGHEST",
  high: "PRIORITY_HIGH",
  medium: "PRIORITY_MEDIUM",
  low: "PRIORITY_LOW",
  lowest: "PRIORITY_LOWEST",
};
const DATE_CONST: Record<string, string> = {
  due: "DATE_DUE",
  scheduled: "DATE_SCHEDULED",
  start: "DATE_START",
  created: "DATE_CREATED",
  doneDate: "DATE_DONE",
  cancelled: "DATE_CANCELLED",
};

function codePoints(text: string): number[] {
  return [...text].map((char) => char.codePointAt(0)!);
}

function hex(text: string): string {
  return codePoints(text)
    .map((cp) => `0x${cp.toString(16)}`)
    .join(" ");
}

function conflict(surface: string, name: string, ts: string, native: string): string {
  return `${surface} "${name}" differs by code point: TS [${hex(ts)}] native [${hex(native)}]`;
}

function nativeStringConst(name: string): string {
  const match = new RegExp(
    `pub const ${name}:\\s*&str\\s*=\\s*"([^"]*)"`,
  ).exec(nativeSource);
  if (!match) throw new Error(`native signifier ${name} not found`);
  return match[1];
}

function toStatusName(variant: string): string {
  return variant.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
}

/** Canonical checkbox chars from the native emitter plus its reader aliases. */
function nativeStatusChars(): Record<string, string> {
  const emitter = /pub fn status_symbol[\s\S]*?match status \{([\s\S]*?)\n    \}/.exec(
    nativeSignifiersSource,
  );
  if (!emitter) throw new Error("native status_symbol not found");
  const reader = /pub const fn from_checkbox_char[\s\S]*?match c \{([\s\S]*?)\n        \}/.exec(
    nativeSource,
  );
  if (!reader) throw new Error("native TaskStatus::from_checkbox_char not found");

  const chars: Record<string, string> = {};
  for (const arm of emitter[1].matchAll(
    /TaskStatus::(\w+)\s*=>\s*'([^'])'/g,
  )) {
    chars[toStatusName(arm[1])] = arm[2];
  }
  for (const arm of reader[1].matchAll(
    /((?:'[^']'\s*\|\s*)*'[^']')\s*=>\s*Self::(\w+)/g,
  )) {
    const name = toStatusName(arm[2]);
    for (const c of arm[1].matchAll(/'([^'])'/g)) {
      if (!chars[name]?.includes(c[1])) chars[name] = (chars[name] ?? "") + c[1];
    }
  }
  return chars;
}

/** Every conflict found; empty means the two models agree code point for point. */
export function checkTaskSignifierParity(schema: ParitySchema = TASK_SIGNIFIER_SCHEMA): string[] {
  const conflicts: string[] = [];

  for (const row of schema.priorities) {
    const constName = PRIORITY_CONST[row.name];
    if (!constName) {
      conflicts.push(`priority "${row.name}" has no native counterpart`);
      continue;
    }
    const native = nativeStringConst(constName);
    if (codePoints(row.emoji).join() !== codePoints(native).join()) {
      conflicts.push(conflict("priority", row.name, row.emoji, native));
    }
  }

  for (const row of schema.dates) {
    const constName = DATE_CONST[row.field];
    if (!constName) {
      conflicts.push(`date "${row.field}" has no native counterpart`);
      continue;
    }
    const native = nativeStringConst(constName);
    if (codePoints(row.emoji).join() !== codePoints(native).join()) {
      conflicts.push(conflict("date", row.field, row.emoji, native));
    }
  }

  const recurrence = nativeStringConst("RECURRENCE");
  if (
    codePoints(schema.recurrence).join() !== codePoints(recurrence).join()
  ) {
    conflicts.push(conflict("recurrence", "recurrence", schema.recurrence, recurrence));
  }

  const nativeStatuses = nativeStatusChars();
  for (const row of schema.statuses) {
    const native = nativeStatuses[row.name];
    if (!native) {
      conflicts.push(`status "${row.name}" has no native counterpart`);
      continue;
    }
    row.chars.forEach((char, index) => {
      const matches =
        index === 0
          ? codePoints(char).join() === codePoints(native[0]).join()
          : native.includes(char);
      if (!matches) {
        conflicts.push(conflict("status", row.name, char, native));
      }
    });
  }

  return conflicts;
}

describe("editor/native task signifier parity", () => {
  it("matches the native model code point for code point on every schema row", () => {
    expect(checkTaskSignifierParity()).toEqual([]);
  });

  it("names the conflicting signifier and surface when a value drifts", () => {
    const conflicts = checkTaskSignifierParity({
      ...TASK_SIGNIFIER_SCHEMA,
      priorities: TASK_SIGNIFIER_SCHEMA.priorities.map((row) =>
        row.name === "medium"
          ? { ...row, emoji: String.fromCodePoint(0x1f53b) }
          : row,
      ),
    });
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toContain('priority "medium"');
    expect(conflicts[0]).toContain("0x1f53b");
    expect(conflicts[0]).toContain("0x1f53c");
  });
});
