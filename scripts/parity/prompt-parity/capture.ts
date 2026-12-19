/**
 * Prompt-parity capture: build the fixture vaults, seed a workspace through
 * the running app, relaunch on the persisted workspace snapshot, then capture
 * every matrix state with pinned viewport/theme/motion/pointer and manifest.
 */
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { captureElement } from "../../agent/screenshot";
import {
  fingerprintVault,
  writeFixtureVaults,
} from "./fixture";
import { PromptDriver } from "./driver";
import { launchApp } from "./launch";
import {
  DEFAULT_MAX_CHANGED_PCT,
  DEFAULT_MIN_SSIM,
  DIFF_TOLERANCE,
  gitInfo,
  readBinaryMeta,
  relativeImagePath,
  sha256,
  writeManifest,
  type Meta,
  type PromptParityManifest,
  type StateManifest,
} from "./manifest";
import { SEED_MANIFEST, seedWorkspace } from "./seed";
import { STATES, type StateExpect, type StateSpec } from "./states";
import type { DomSnapshot } from "./driver";

export interface CaptureOptions {
  outDir: string;
  tag: string;
  binary: string;
  calibrationCss?: string | null;
  keepProfile?: boolean;
  port?: number;
}

const ROOT = path.resolve(import.meta.dir, "../../..");
const DEFAULT_BINARY = path.join(
  ROOT,
  "apps/desktop/dist-packages/linux-unpacked/desktop",
);

export function defaultBinaryPath(): string {
  return DEFAULT_BINARY;
}

function normalizeText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function rowsMatch(actual: number, expected: StateExpect["rows"]): boolean {
  if (typeof expected === "number") return actual === expected;
  return actual >= expected.min && (expected.max === undefined || actual <= expected.max);
}

function scrollMatches(actual: number, expected: StateExpect["scrollTop"]): boolean {
  if (typeof expected === "number") return Math.abs(actual - expected) <= 0.5;
  if (expected.min !== undefined && actual < expected.min) return false;
  if (expected.max !== undefined && actual > expected.max) return false;
  return true;
}

export function assertState(state: StateSpec, snap: DomSnapshot): void {
  const expect = state.expect;
  const failures: string[] = [];
  const fail = (message: string) => failures.push(message);
  const dialogText = normalizeText(snap.dialogText);

  if (!snap.dialogPresent || !snap.dialogVisible) fail("dialog not open/visible");
  if (!snap.inputPresent) fail("prompt input missing");
  if (!snap.inputFocused) fail("prompt input is not focused");
  if (!snap.listboxPresent) fail("listbox missing");
  if (snap.loading) fail("surface still reports loading");

  if (expect.dialogWithinViewport) {
    const rect = snap.dialogRect;
    if (!rect) {
      fail("dialog rect missing");
    } else {
      const eps = 1;
      if (
        rect.x < -eps ||
        rect.y < -eps ||
        rect.x + rect.width > snap.viewport.width + eps ||
        rect.y + rect.height > snap.viewport.height + eps
      ) {
        fail(
          `dialog outside viewport: rect=${JSON.stringify(rect)} viewport=${JSON.stringify(snap.viewport)}`,
        );
      }
    }
  }

  if (snap.inputValue !== expect.query) {
    fail(`query: expected ${JSON.stringify(expect.query)}, got ${JSON.stringify(snap.inputValue)}`);
  }
  if (!rowsMatch(snap.rowCount, expect.rows)) {
    fail(`rowCount: expected ${JSON.stringify(expect.rows)}, got ${snap.rowCount}`);
  }
  if (snap.selectedIndex !== expect.selectedIndex) {
    fail(`selectedIndex: expected ${String(expect.selectedIndex)}, got ${String(snap.selectedIndex)}`);
  }
  if (snap.activeDescendant !== expect.activeDescendant) {
    fail(
      `activeDescendant: expected ${JSON.stringify(expect.activeDescendant)}, got ${JSON.stringify(snap.activeDescendant)}`,
    );
  }
  if (!scrollMatches(snap.scrollTop, expect.scrollTop)) {
    fail(`scrollTop: expected ${JSON.stringify(expect.scrollTop)}, got ${snap.scrollTop}`);
  }
  if (expect.selectedRowId !== undefined) {
    if (snap.selectedRow?.id !== expect.selectedRowId) {
      fail(
        `selectedRowId: expected ${JSON.stringify(expect.selectedRowId)}, got ${JSON.stringify(snap.selectedRow?.id ?? null)}`,
      );
    }
  }
  if (expect.selectedRowTextContains !== undefined) {
    const text = snap.selectedRow?.text ?? "";
    if (!text.includes(expect.selectedRowTextContains)) {
      fail(
        `selectedRowText: expected to contain ${JSON.stringify(expect.selectedRowTextContains)}, got ${JSON.stringify(text)}`,
      );
    }
  }
  if (expect.selectedPinned !== undefined) {
    const actual = snap.selectedRow?.pinned ?? false;
    if (actual !== expect.selectedPinned) {
      fail(`selectedPinned: expected ${expect.selectedPinned}, got ${actual}`);
    }
  }
  if (expect.selectedPinPressed !== undefined) {
    const actual = snap.selectedRow?.pinTogglePressed ?? null;
    if (actual !== expect.selectedPinPressed) {
      fail(
        `selectedPinPressed: expected ${String(expect.selectedPinPressed)}, got ${String(actual)}`,
      );
    }
  }
  if (expect.selectedRowHeightMin !== undefined) {
    if ((snap.selectedRowHeight ?? 0) < expect.selectedRowHeightMin) {
      fail(
        `selectedRowHeight: expected >= ${expect.selectedRowHeightMin}, got ${String(snap.selectedRowHeight)}`,
      );
    }
  }
  if (expect.createRow !== undefined) {
    const actual = snap.createRow !== null;
    if (actual !== expect.createRow) fail(`createRow present: expected ${expect.createRow}, got ${actual}`);
  }
  if (expect.minHighlighted !== undefined) {
    if (snap.highlightedCount < expect.minHighlighted) {
      fail(
        `highlighted .sat-match count: expected >= ${expect.minHighlighted}, got ${snap.highlightedCount}`,
      );
    }
  }
  for (const text of expect.containsText ?? []) {
    if (!dialogText.includes(normalizeText(text))) {
      fail(`dialog text missing ${JSON.stringify(text)}`);
    }
  }
  for (const text of expect.absentText ?? []) {
    if (dialogText.includes(normalizeText(text))) {
      fail(`dialog text unexpectedly contains ${JSON.stringify(text)}`);
    }
  }
  if (expect.orderedText && expect.orderedText.length > 0) {
    let cursor = 0;
    for (const text of expect.orderedText) {
      const needle = normalizeText(text);
      const at = dialogText.indexOf(needle, cursor);
      if (at < 0) {
        fail(`orderedText: ${JSON.stringify(text)} not found after offset ${cursor}`);
        break;
      }
      cursor = at + needle.length;
    }
  }
  if (expect.placeholder !== undefined && snap.inputPlaceholder !== expect.placeholder) {
    fail(
      `placeholder: expected ${JSON.stringify(expect.placeholder)}, got ${JSON.stringify(snap.inputPlaceholder)}`,
    );
  }
  for (const [label, pressed] of Object.entries(expect.pinPressed ?? {})) {
    const toggle = snap.pinToggles.find((entry) => entry.label === label);
    if (!toggle) {
      fail(`pin toggle missing: ${label}`);
    } else if (toggle.pressed !== pressed) {
      fail(`pin toggle ${label}: expected pressed=${pressed}, got ${toggle.pressed}`);
    }
  }
  if (expect.segmentedLabel !== undefined) {
    if (!snap.segmented) {
      fail("segmented control missing");
    } else if (snap.segmented.label !== expect.segmentedLabel) {
      fail(
        `segmented label: expected ${JSON.stringify(expect.segmentedLabel)}, got ${JSON.stringify(snap.segmented.label)}`,
      );
    }
  }
  if (expect.segmentedChecked !== undefined) {
    const item = snap.segmented?.items.find(
      (entry) => entry.text.toLowerCase() === expect.segmentedChecked!.toLowerCase(),
    );
    if (!item) {
      fail(
        `segmented item ${JSON.stringify(expect.segmentedChecked)} missing (items=${JSON.stringify(snap.segmented?.items ?? [])})`,
      );
    } else if (!item.checked) {
      fail(
        `segmented item ${JSON.stringify(expect.segmentedChecked)} not checked (items=${JSON.stringify(snap.segmented?.items ?? [])})`,
      );
    }
  }

  if (failures.length > 0) {
    const summary = {
      query: snap.inputValue,
      placeholder: snap.inputPlaceholder,
      rowCount: snap.rowCount,
      visibleRowIds: snap.visibleRowIds,
      selectedIndex: snap.selectedIndex,
      selectedRow: snap.selectedRow,
      selectedRowHeight: snap.selectedRowHeight,
      activeDescendant: snap.activeDescendant,
      scrollTop: snap.scrollTop,
      scrollHeight: snap.scrollHeight,
      clientHeight: snap.clientHeight,
      highlightedCount: snap.highlightedCount,
      createRow: snap.createRow,
      pinToggles: snap.pinToggles.slice(0, 8),
      segmented: snap.segmented,
      dialogRect: snap.dialogRect,
      viewport: snap.viewport,
      theme: snap.theme,
      reducedMotion: snap.reducedMotion,
      dialogTextSample: dialogText.slice(0, 500),
    };
    throw new Error(
      `state "${state.name}" failed ${failures.length} assertion(s):\n` +
        failures.map((line) => `  - ${line}`).join("\n") +
        `\n  snapshot: ${JSON.stringify(summary, null, 2)}`,
    );
  }
}

function surfaceLabel(name: string): string {
  if (name.startsWith("palette-")) return "command-palette";
  if (name.startsWith("switcher-")) return "quick-switcher";
  if (name.startsWith("template-")) return "template-picker";
  if (name.startsWith("search-")) return "search-modal";
  if (name.startsWith("canvas-note-")) return "canvas-note-picker";
  if (name.startsWith("canvas-asset-")) return "canvas-asset-picker";
  return name;
}

export async function capturePromptParity(
  options: CaptureOptions,
): Promise<{ manifest: PromptParityManifest; manifestPath: string }> {
  const outDir = path.resolve(options.outDir);
  const binary = path.resolve(options.binary);
  if (!existsSync(binary)) throw new Error(`bench binary missing: ${binary}`);
  const binaryMeta = readBinaryMeta(binary);
  const git = gitInfo(ROOT);
  if (typeof binaryMeta.gitHead !== "string" || binaryMeta.gitHead !== git.head) {
    throw new Error(
      `bench binary metadata gitHead ${JSON.stringify(binaryMeta.gitHead)} does not match ` +
        `captured source HEAD ${git.head}; rebuild the bench binary from the target commit`,
    );
  }

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(path.join(outDir, "screenshots"), { recursive: true });

  const vaultPath = path.join(outDir, "vault");
  const secondaryVaultPath = path.join(outDir, "secondary-vault");
  const fixture = writeFixtureVaults(vaultPath, secondaryVaultPath);
  const pristine = fingerprintVault(vaultPath);
  if (pristine.sha256 !== fixture.sha256 || pristine.fileCount !== fixture.fileCount) {
    throw new Error("fixture vault fingerprint mismatch after generation");
  }

  // Pass 1: seed through the app's own actions and wait for the workspace
  // snapshot to persist into the vault.
  const seedApp = await launchApp({
    binary,
    vaultPath,
    secondaryVaultPath,
    outDir: path.join(outDir, "seed-run"),
    keepProfile: options.keepProfile,
  });
  try {
    await seedWorkspace(seedApp.api, vaultPath);
  } finally {
    await seedApp.close();
  }

  // Pass 2: relaunch on the persisted workspace snapshot and capture states.
  const app = await launchApp({
    binary,
    vaultPath,
    secondaryVaultPath,
    outDir,
    keepProfile: options.keepProfile,
    port: options.port,
  });
  const driver = new PromptDriver(app.api, app.api.cdp);
  const states: StateManifest[] = [];
  try {
    await driver.injectCaptureStyle(options.calibrationCss ?? null);
    await driver.setViewport(1280, 900, false);
    await driver.applyTheme("dark");
    await driver.neutralPointer();
    await driver.settle();

    for (const state of STATES) {
      await driver.closeAllOverlays();
      await driver.setViewport(
        state.viewport.width,
        state.viewport.height,
        state.reducedMotion,
      );
      await driver.applyTheme(state.theme);
      await driver.neutralPointer();
      await driver.settle();
      await state.prepare(driver);
      await driver.settle();

      const snap = await driver.readDom(state.surface);
      assertState(state, snap);

      const pngPath = path.join(outDir, "screenshots", `${state.name}.png`);
      const shot = await captureElement(app.api.cdp, state.captureSelector, pngPath, {
        margin: state.margin,
        scale: state.scale,
        fullFrame: true,
      });
      const bytes = readFileSync(pngPath);
      states.push({
        name: state.name,
        surface: surfaceLabel(state.name),
        selector: state.captureSelector,
        file: relativeImagePath(path.join("screenshots", `${state.name}.png`)),
        sha256: sha256(bytes),
        bytes: bytes.byteLength,
        clip: shot.clip,
        viewport: state.viewport,
        scale: state.scale,
        margin: state.margin,
        theme: state.theme,
        reducedMotion: state.reducedMotion,
        query: snap.inputValue,
        rowCount: snap.rowCount,
        selectedIndex: snap.selectedIndex,
        selectedRow: snap.selectedRow,
        selectedRowHeight: snap.selectedRowHeight,
        activeDescendant: snap.activeDescendant,
        scrollTop: snap.scrollTop,
        visibleRowIds: snap.visibleRowIds,
        pointer: driver.pointer ? { ...driver.pointer } : null,
        assertions: JSON.parse(JSON.stringify(state.expect)) as Record<string, unknown>,
      });
    }
  } finally {
    await driver.clearEmulation();
    await app.close();
  }

  const manifest: PromptParityManifest = {
    schema: 1,
    tool: "prompt-parity",
    tag: options.tag,
    capturedAt: new Date().toISOString(),
    env: {
      platform: process.platform,
      arch: process.arch,
      bunVersion: Bun.version,
      binary,
      binaryMeta: binaryMeta as Meta,
      gitHead: git.head,
      gitDirty: git.dirty,
      vault: {
        primaryPath: vaultPath,
        secondaryPath: secondaryVaultPath,
        fileCount: pristine.fileCount,
        sha256: pristine.sha256,
      },
      devicePixelRatio: 1,
      themeDefault: "dark",
      mediaDefault: "no-preference",
      pointer: { neutral: { x: 2, y: 2 } },
      seed: JSON.parse(JSON.stringify(SEED_MANIFEST)) as typeof SEED_MANIFEST,
    },
    thresholds: {
      minSsim: DEFAULT_MIN_SSIM,
      maxChangedPct: DEFAULT_MAX_CHANGED_PCT,
      diffTolerance: DIFF_TOLERANCE,
    },
    calibration: options.calibrationCss ? { css: options.calibrationCss } : null,
    states,
  };
  const manifestPath = writeManifest(outDir, manifest);
  return { manifest, manifestPath };
}
