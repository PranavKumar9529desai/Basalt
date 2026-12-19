/**
 * Pure comparator selftest: exercises the compare gate with generated PNGs
 * and manifests (identity, changed pixel, missing/extra state, dimension
 * mismatch, metadata mismatch, missing image, vault fingerprint mismatch).
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { deflateSync } from "node:zlib";
import { compareCaptures } from "./compare";
import {
  DEFAULT_MAX_CHANGED_PCT,
  DEFAULT_MIN_SSIM,
  DIFF_TOLERANCE,
  writeManifest,
  type PromptParityManifest,
  type StateManifest,
} from "./manifest";

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)), false);
  return out;
}

function encodePng(width: number, height: number, pixels: Uint8Array): Buffer {
  const stride = width * 4;
  const raw = new Uint8Array(height * (stride + 1));
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    raw.set(pixels.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, width, false);
  view.setUint32(4, height, false);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", new Uint8Array(deflateSync(raw))),
    chunk("IEND", new Uint8Array()),
  ];
  return Buffer.concat(parts);
}

function fillPng(width: number, height: number, rgb: [number, number, number]): Uint8Array {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    data[i * 4] = rgb[0];
    data[i * 4 + 1] = rgb[1];
    data[i * 4 + 2] = rgb[2];
    data[i * 4 + 3] = 255;
  }
  return data;
}

interface FixtureState {
  name?: string;
  pixels?: Uint8Array;
  width?: number;
  height?: number;
  viewport?: { width: number; height: number };
  theme?: string;
  missingFile?: boolean;
  pngBytes?: Buffer;
}

interface FixtureSpec {
  tag: string;
  states: FixtureState[];
  vaultSha?: string;
}

function stateManifest(
  name: string,
  file: string,
  width: number,
  height: number,
  viewport: { width: number; height: number },
  theme: string,
  bytes: number,
): StateManifest {
  return {
    name,
    surface: "command-palette",
    selector: "[data-palette]",
    file,
    sha256: "test",
    bytes,
    clip: { x: 0, y: 0, width, height },
    viewport,
    scale: 2,
    margin: 12,
    theme,
    reducedMotion: false,
    query: "",
    rowCount: 1,
    selectedIndex: 0,
    selectedRow: { id: "row-0", text: "Row", pinned: false, pinTogglePressed: null },
    selectedRowHeight: 42,
    activeDescendant: "row-0",
    scrollTop: 0,
    visibleRowIds: ["row-0"],
    assertions: { query: "" },
  };
}

function writeFixture(root: string, spec: FixtureSpec): string {
  mkdirSync(path.join(root, "screenshots"), { recursive: true });
  const states: StateManifest[] = [];
  for (let i = 0; i < spec.states.length; i += 1) {
    const state = spec.states[i]!;
    const name = state.name ?? `state-${i}`;
    const width = state.width ?? 8;
    const height = state.height ?? 8;
    const pixels = state.pixels ?? fillPng(width, height, [20 + i * 10, 40, 60]);
    const bytes = state.pngBytes ?? encodePng(width, height, pixels);
    const file = `screenshots/${name}.png`;
    if (!state.missingFile) {
      writeFileSync(path.join(root, file), bytes);
    }
    states.push(
      stateManifest(
        name,
        file,
        width,
        height,
        state.viewport ?? { width: 1280, height: 900 },
        state.theme ?? "dark",
        bytes.byteLength,
      ),
    );
  }
  const manifest: PromptParityManifest = {
    schema: 1,
    tool: "prompt-parity",
    tag: spec.tag,
    capturedAt: "2026-12-19T00:00:00.000Z",
    env: {
      platform: "linux",
      arch: "x64",
      bunVersion: Bun.version,
      binary: "/test/desktop",
      binaryMeta: { viteBench: true, gitHead: "test", builtAt: "2026-12-19T00:00:00.000Z" },
      gitHead: "test",
      gitDirty: false,
      vault: {
        primaryPath: "/test/vault",
        secondaryPath: "/test/secondary",
        fileCount: 54,
        sha256: spec.vaultSha ?? "vault-sha",
      },
      devicePixelRatio: 1,
      themeDefault: "dark",
      mediaDefault: "no-preference",
    },
    thresholds: {
      minSsim: DEFAULT_MIN_SSIM,
      maxChangedPct: DEFAULT_MAX_CHANGED_PCT,
      diffTolerance: DIFF_TOLERANCE,
    },
    calibration: null,
    states,
  };
  writeManifest(root, manifest);
  return root;
}

function expect(condition: boolean, message: string): void {
  if (!condition) throw new Error(`selftest failed: ${message}`);
}

export function runCompareSelftest(): void {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "prompt-parity-selftest-"));
  try {
    const base = writeFixture(path.join(tmp, "base"), {
      tag: "baseline",
      states: [
        { name: "state-ok" },
        { name: "state-changed" },
        { name: "state-dim" },
        { name: "state-meta" },
        { name: "state-missing" },
        { name: "state-file" },
      ],
    });
    const changedPixels = fillPng(8, 8, [30, 40, 60]);
    changedPixels[0] = 250;
    const same = writeFixture(path.join(tmp, "same"), {
      tag: "candidate",
      states: [
        { name: "state-ok" },
        { name: "state-changed" },
        { name: "state-dim" },
        { name: "state-meta" },
        { name: "state-missing" },
        { name: "state-file" },
      ],
    });
    const identical = compareCaptures({
      baseline: base,
      candidate: same,
      outDir: path.join(tmp, "cmp-identical"),
    });
    expect(identical.exitCode === 0, "identical capture must pass");
    expect(
      identical.report.states.every(
        (state) => state.status === "pass" && state.metrics?.ssim === 1 && state.metrics?.changedPixels === 0,
      ),
      "identical states must be SSIM 1 / 0 changed pixels",
    );

    const broken = writeFixture(path.join(tmp, "broken"), {
      tag: "broken",
      states: [
        { name: "state-ok" },
        { name: "state-changed", pixels: changedPixels },
        { name: "state-dim", width: 9, height: 8, pixels: fillPng(9, 8, [20, 40, 60]) },
        { name: "state-meta", viewport: { width: 520, height: 760 } },
        { name: "state-file", missingFile: true },
        { name: "state-extra" },
      ],
    });
    const brokenResult = compareCaptures({
      baseline: base,
      candidate: broken,
      outDir: path.join(tmp, "cmp-broken"),
    });
    expect(brokenResult.exitCode === 1, "broken capture must fail");
    const byName = new Map(brokenResult.report.states.map((state) => [state.state, state]));
    expect(byName.get("state-ok")?.status === "pass", "state-ok should pass");
    expect(byName.get("state-changed")?.status === "fail", "changed pixel state must fail");
    expect(
      byName.get("state-changed")?.metrics!.changedPixels === 1,
      "changed pixel metric should be 1",
    );
    expect(
      byName.get("state-dim")?.reasons.some((reason) => reason.includes("dimension mismatch")),
      "dimension mismatch must fail with dimension reason",
    );
    expect(
      byName.get("state-meta")?.reasons.some((reason) => reason.includes("metadata")),
      "viewport metadata mismatch must fail",
    );
    expect(
      byName.get("state-missing")?.reasons.includes("missing state in candidate"),
      "missing candidate state must fail",
    );
    expect(
      byName.get("state-extra")?.reasons.some((reason) => reason.includes("unexpected state")),
      "extra candidate state must fail",
    );
    expect(
      byName.get("state-file")?.reasons.some((reason) => reason.includes("candidate image missing")),
      "missing candidate image must fail",
    );
    const reportMd = readFileSync(brokenResult.reportMarkdownPath, "utf8");
    expect(reportMd.includes("state-changed"), "markdown report names failed state");
    expect(reportMd.includes("Baseline image:"), "markdown report lists image paths");
    const reportJson = JSON.parse(readFileSync(brokenResult.reportJsonPath, "utf8")) as {
      states: Array<{ state: string }>;
    };
    expect(reportJson.states.length === 7, "report.json lists every state");

    const wrongVault = writeFixture(path.join(tmp, "vault-mismatch"), {
      tag: "candidate",
      vaultSha: "different-vault",
      states: [{ name: "state-ok" }],
    });
    const vaultResult = compareCaptures({
      baseline: writeFixture(path.join(tmp, "base-single"), {
        tag: "baseline",
        states: [{ name: "state-ok" }],
      }),
      candidate: wrongVault,
      outDir: path.join(tmp, "cmp-vault"),
    });
    expect(vaultResult.exitCode === 1, "vault fingerprint mismatch must fail");
    expect(
      vaultResult.report.summary.overallFailures.some((failure) =>
        failure.includes("vault fingerprint mismatch"),
      ),
      "vault mismatch reported",
    );
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
