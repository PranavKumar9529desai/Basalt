#!/usr/bin/env bun
/**
 * `agent:doctor | list | call | screenshot | witness` — the one agent CLI door.
 * Agents use this instead of writing CDP: exit 0 usable, 1 tool failure, 2 env not ready.
 *
 * With `--json`, stdout carries strictly JSON and every diagnostic goes to stderr.
 */
import path from "node:path";
import { connect, DEFAULT_PORT, type Cdp } from "./cdp";
import { arg, flag, positionals } from "./args";
import { findActiveRuntime } from "./runtime";
import {
  AgentSessionError,
  getActiveDevInstance,
  openSession,
  resolveAgentPort,
  waitForRegistry,
} from "./session";
import {
  agentPortResolutionLines,
  collectStaticProvenance,
  findWorktreeRoot,
  getDevInstanceLogPath,
  resolveArtifactPath,
  type StaticProvenance,
} from "./instance";
import {
  captureScreenshot,
  parseClip,
  parseViewport,
  SCREENSHOT_SURFACES,
  type Box,
} from "./screenshot";
import type { AgentToolSpec } from "../../apps/desktop/src/renderer/shared/agent/catalog";
import {
  capStopMessage,
  ffmpegMissingMessage,
  findFfmpeg,
  record,
} from "./witness";

function port(): number {
  return resolveAgentPort(Number(arg("port")) || undefined, arg("instance"));
}

function emitJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

interface RuntimeProbe {
  vaultPath: string | null;
  visibility: string;
  visible: boolean;
  focused: boolean;
}

async function probeRuntime(cdp: Cdp): Promise<RuntimeProbe | null> {
  try {
    const json = await cdp.evaluate<string>(
      `JSON.stringify((() => {
        const runtime = globalThis.__basaltAppRuntime;
        const vaultPath =
          runtime && typeof runtime.vaultPath === "string" ? runtime.vaultPath : null;
        return {
          vaultPath,
          visibility: document.visibilityState,
          visible: document.visibilityState === "visible",
          focused: document.hasFocus(),
        };
      })())`,
      { timeoutMs: 3_000 },
    );
    return JSON.parse(json) as RuntimeProbe;
  } catch {
    return null;
  }
}

interface LoadedWasmProbe {
  url: string;
  sha256?: string;
  bytes?: number;
  error?: string;
}

async function probeLoadedWasm(cdp: Cdp): Promise<LoadedWasmProbe | null> {
  try {
    const json = await cdp.evaluate<string | null>(
      `(async () => {
        try {
          const entries = performance
            .getEntriesByType("resource")
            .map((entry) => entry.name)
            .filter((name) => /frontmatter\\.wasm/i.test(name));
          if (entries.length === 0) return null;
          const url = entries[entries.length - 1];
          const response = await fetch(url);
          const buffer = await response.arrayBuffer();
          const digest = await crypto.subtle.digest("SHA-256", buffer);
          const sha256 = [...new Uint8Array(digest)]
            .map((byte) => byte.toString(16).padStart(2, "0"))
            .join("");
          return JSON.stringify({ url, bytes: buffer.byteLength, sha256 });
        } catch (error) {
          return JSON.stringify({
            url: "unknown",
            error: error instanceof Error ? error.message : String(error),
          });
        }
      })()`,
      { awaitPromise: true, timeoutMs: 4_000 },
    );
    return json === null ? null : (JSON.parse(json) as LoadedWasmProbe);
  } catch {
    return null;
  }
}

function gitLine(provenance: StaticProvenance): string {
  if (!provenance.git.head) {
    return `git           unavailable${provenance.git.error ? ` (${provenance.git.error})` : ""}`;
  }
  if (provenance.git.dirty) {
    return `git           ${provenance.git.head} dirty (${provenance.git.changes.length} change${provenance.git.changes.length === 1 ? "" : "s"})`;
  }
  return `git           ${provenance.git.head} clean`;
}

function addonLine(provenance: StaticProvenance): string {
  const { addon } = provenance;
  if (!addon.path) return "addon         not built (no target/**/libbasalt.node or basalt.node)";
  if (!addon.file.exists) {
    return `addon         ${addon.path} (${addon.source}, missing on disk)`;
  }
  return `addon         ${addon.path} sha256=${addon.file.sha256} bytes=${addon.file.bytes} (${addon.source})`;
}

function wasmLine(provenance: StaticProvenance, loaded: LoadedWasmProbe | null): string {
  const { wasm } = provenance;
  if (!wasm.exists) return `wasm          ${wasm.path} missing`;
  const state = wasm.stale
    ? `stale (newer Rust source: ${wasm.newestSource?.path ?? "unknown"})`
    : "fresh";
  const loadedText = loaded?.sha256
    ? loaded.sha256 === wasm.sha256
      ? " loaded=match"
      : ` loaded=${loaded.sha256} (differs from disk)`
    : loaded?.error
      ? ` loaded=error(${loaded.error})`
      : "";
  return `wasm          ${wasm.path} sha256=${wasm.sha256} bytes=${wasm.bytes} ${state}${loadedText}`;
}

async function doctor(): Promise<number> {
  const json = flag("json");
  const worktree = findWorktreeRoot();
  const activeInstance = getActiveDevInstance(arg("instance"));
  const logPath = activeInstance
    ? getDevInstanceLogPath(worktree, activeInstance.id)
    : undefined;
  const staticProvenance = collectStaticProvenance(worktree, { logPath });
  const lines: string[] = [];
  const red: string[] = [];
  let cdpPort: number | null = null;
  let portError: string | null = null;
  try {
    cdpPort = port();
  } catch (error) {
    portError = errorMessage(error);
  }

  const sourceLines: string[] = [];
  if (cdpPort !== null) {
    lines.push(`port          ${cdpPort}`);
    const envPortRaw = Number(process.env.BASALT_CDP_PORT);
    sourceLines.push(
      ...agentPortResolutionLines({
        port: cdpPort,
        explicitPort: Number(arg("port")) || undefined,
        envPort: envPortRaw > 0 && Number.isFinite(envPortRaw) ? envPortRaw : undefined,
        marker: activeInstance,
        worktree,
        explicitInstanceId: arg("instance") ?? process.env.BASALT_INSTANCE_ID,
        defaultPort: DEFAULT_PORT,
      }),
    );
    lines.push(...sourceLines);
  } else {
    lines.push(`port          unresolved (${portError})`);
    red.push(`port          ${portError}`);
  }
  if (activeInstance) {
    lines.push(`instance      ${activeInstance.id}`);
    lines.push(`mode          agent`);
  } else {
    lines.push(`mode          dev`);
  }
  lines.push(`worktree      ${worktree}`);
  lines.push(gitLine(staticProvenance));
  lines.push(addonLine(staticProvenance));
  // ffmpeg is optional, so this is a warning line and not part of `red`.
  const ffmpeg = findFfmpeg();
  lines.push(
    `ffmpeg        ${ffmpeg ? `available (${ffmpeg})` : `missing — ${ffmpegMissingMessage()}`}`,
  );
  lines.push(
    `wasm-target   ${staticProvenance.rustWasmTarget.target} ${
      staticProvenance.rustWasmTarget.available ? "installed" : "missing"
    }${staticProvenance.rustWasmTarget.toolchain ? ` (toolchain ${staticProvenance.rustWasmTarget.toolchain})` : ""} — ${staticProvenance.rustWasmTarget.detail}`,
  );

  let cdp: Cdp | null = null;
  let runtimeProbe: RuntimeProbe | null = null;
  let loadedWasm: LoadedWasmProbe | null = null;
  let registryInfo: {
    state: string;
    version?: string;
    build?: string;
    tools?: number;
    mutate?: boolean;
    reason?: string;
  } = { state: "not-checked" };
  let appLine: string | null = null;
  let appInfo: { target: string; url: string } | null = null;
  let connectError: string | null = null;

  if (cdpPort === null) {
    lines.push(`verdict       unusable`);
    if (json) {
      emitJson({
        usable: false,
        verdict: "unusable",
        port: null,
        source: sourceLines,
        instance: activeInstance?.id ?? null,
        mode: activeInstance ? "agent" : "dev",
        worktree,
        git: staticProvenance.git,
        vaultPath: activeInstance?.vaultCopy ?? null,
        addon: {
          path: staticProvenance.addon.path,
          source: staticProvenance.addon.source,
          exists: staticProvenance.addon.file.exists,
          sha256: staticProvenance.addon.file.sha256 ?? null,
          bytes: staticProvenance.addon.file.bytes ?? null,
        },
        wasm: {
          path: staticProvenance.wasm.path,
          exists: staticProvenance.wasm.exists,
          sha256: staticProvenance.wasm.sha256 ?? null,
          bytes: staticProvenance.wasm.bytes ?? null,
          stale: staticProvenance.wasm.stale,
          loaded: null,
        },
        window: null,
        rustWasmTarget: staticProvenance.rustWasmTarget,
        ffmpeg: { available: Boolean(ffmpeg), path: ffmpeg },
        registry: registryInfo,
        app: null,
        red,
        error: portError,
      });
    } else {
      console.log(lines.join("\n"));
      if (portError) console.error(`agent:doctor: ${portError}`);
    }
    return 2;
  }

  try {
    cdp = await connect({ port: cdpPort, waitMs: 1_500 });
    appLine = `app           running (target ${cdp.target.id || "?"} ${cdp.target.url})`;
    appInfo = { target: cdp.target.id || "?", url: cdp.target.url };
    runtimeProbe = await probeRuntime(cdp);
    loadedWasm = await probeLoadedWasm(cdp);
    lines.push(`vault         ${runtimeProbe?.vaultPath ?? activeInstance?.vaultCopy ?? "(none)"}`);
    if (runtimeProbe) {
      lines.push(
        `window        ${runtimeProbe.visibility} ${runtimeProbe.focused ? "focused" : "unfocused"}`,
      );
    } else {
      lines.push("window        unavailable");
    }
    lines.push(wasmLine(staticProvenance, loadedWasm));
    lines.push(appLine);
  } catch (error) {
    connectError = errorMessage(error);
    const active = findActiveRuntime(process.env.BASALT_USER_DATA_DIR);
    if (active) {
      if (active.marker.mode === "packaged") {
        red.push(`app           packaged instance running without CDP (PID ${active.marker.pid})`);
        lines.push(`help          close the packaged app or launch a dev instance via: bun run agent:dev`);
      } else {
        red.push(
          `app           instance running (PID ${active.marker.pid}, mode ${active.marker.mode}) but CDP port ${cdpPort} is not responding`,
        );
      }
    } else {
      red.push(`app           not reachable — run: bun run dev`);
    }
    lines.push(`vault         ${activeInstance?.vaultCopy ?? "(none)"}`);
    lines.push("window        unavailable");
    lines.push(wasmLine(staticProvenance, null));
    lines.push(...red);
    lines.push(`verdict       unusable (${connectError})`);
    if (json) {
      emitJson({
        usable: false,
        verdict: "unusable",
        port: cdpPort,
        source: sourceLines,
        instance: activeInstance?.id ?? null,
        mode: activeInstance ? "agent" : "dev",
        worktree,
        git: staticProvenance.git,
        vaultPath: activeInstance?.vaultCopy ?? null,
        addon: {
          path: staticProvenance.addon.path,
          source: staticProvenance.addon.source,
          exists: staticProvenance.addon.file.exists,
          sha256: staticProvenance.addon.file.sha256 ?? null,
          bytes: staticProvenance.addon.file.bytes ?? null,
        },
        wasm: {
          path: staticProvenance.wasm.path,
          exists: staticProvenance.wasm.exists,
          sha256: staticProvenance.wasm.sha256 ?? null,
          bytes: staticProvenance.wasm.bytes ?? null,
          stale: staticProvenance.wasm.stale,
          loaded: null,
        },
        window: null,
        rustWasmTarget: staticProvenance.rustWasmTarget,
        ffmpeg: { available: Boolean(ffmpeg), path: ffmpeg },
        registry: registryInfo,
        app: null,
        red,
        error: connectError,
      });
    } else {
      console.log(lines.join("\n"));
    }
    return 2;
  }

  try {
    const registry = await waitForRegistry(cdp);
    if (registry.state === "present") {
      const count = registry.info.tools.length;
      registryInfo = {
        state: "present",
        version: registry.info.version,
        build: registry.info.build,
        tools: count,
        mutate: registry.info.mutate,
      };
      lines.push(`registry      present (${registry.info.version})`);
      lines.push(`build         ${registry.info.build}`);
      lines.push(`tools         ${count}`);
      lines.push(`mutate        ${registry.info.mutate ? "enabled" : "disabled (read-only)"}`);
      if (count === 0) red.push("tools         0 tools registered");
    } else if (registry.state === "absent") {
      registryInfo = { state: "absent" };
      red.push(
        "registry      absent — this build has no agent tools (release build, or the install gate did not run)",
      );
    } else {
      registryInfo = { state: "error", reason: registry.reason };
      red.push(`registry      ${registry.reason}`);
    }
  } finally {
    cdp.close();
  }

  const vaultPath = runtimeProbe?.vaultPath ?? activeInstance?.vaultCopy ?? null;
  if (red.length > 0) {
    lines.push(...red);
    lines.push("verdict       unusable");
    if (json) {
      emitJson({
        usable: false,
        verdict: "unusable",
        port: cdpPort,
        source: sourceLines,
        instance: activeInstance?.id ?? null,
        mode: activeInstance ? "agent" : "dev",
        worktree,
        git: staticProvenance.git,
        vaultPath,
        addon: {
          path: staticProvenance.addon.path,
          source: staticProvenance.addon.source,
          exists: staticProvenance.addon.file.exists,
          sha256: staticProvenance.addon.file.sha256 ?? null,
          bytes: staticProvenance.addon.file.bytes ?? null,
        },
        wasm: {
          path: staticProvenance.wasm.path,
          exists: staticProvenance.wasm.exists,
          sha256: staticProvenance.wasm.sha256 ?? null,
          bytes: staticProvenance.wasm.bytes ?? null,
          stale: staticProvenance.wasm.stale,
          loaded: loadedWasm,
        },
        window: runtimeProbe
          ? {
              visibility: runtimeProbe.visibility,
              visible: runtimeProbe.visible,
              focused: runtimeProbe.focused,
            }
          : null,
        rustWasmTarget: staticProvenance.rustWasmTarget,
        ffmpeg: { available: Boolean(ffmpeg), path: ffmpeg },
        registry: registryInfo,
        app: appInfo,
        red,
      });
    } else {
      console.log(lines.join("\n"));
    }
    return 2;
  }
  lines.push("verdict       usable");
  if (json) {
    emitJson({
      usable: true,
      verdict: "usable",
      port: cdpPort,
      source: sourceLines,
      instance: activeInstance?.id ?? null,
      mode: activeInstance ? "agent" : "dev",
      worktree,
      git: staticProvenance.git,
      vaultPath,
      addon: {
        path: staticProvenance.addon.path,
        source: staticProvenance.addon.source,
        exists: staticProvenance.addon.file.exists,
        sha256: staticProvenance.addon.file.sha256 ?? null,
        bytes: staticProvenance.addon.file.bytes ?? null,
      },
      wasm: {
        path: staticProvenance.wasm.path,
        exists: staticProvenance.wasm.exists,
        sha256: staticProvenance.wasm.sha256 ?? null,
        bytes: staticProvenance.wasm.bytes ?? null,
        stale: staticProvenance.wasm.stale,
        loaded: loadedWasm,
      },
      window: runtimeProbe
        ? {
            visibility: runtimeProbe.visibility,
            visible: runtimeProbe.visible,
            focused: runtimeProbe.focused,
          }
        : null,
      rustWasmTarget: staticProvenance.rustWasmTarget,
      ffmpeg: { available: Boolean(ffmpeg), path: ffmpeg },
      registry: registryInfo,
      app: appInfo,
      red,
    });
  } else {
    console.log(lines.join("\n"));
  }
  return 0;
}

function formatRow(tool: AgentToolSpec): string {
  const tags = [
    tool.runtime ?? "renderer",
    tool.annotations?.readOnlyHint ? "read" : "write",
    tool.annotations?.consequentialHint ? "consequential" : "",
  ]
    .filter(Boolean)
    .join(",");
  return `  ${tool.name.padEnd(18)} ${tags.padEnd(20)} ${tool.description.split(".")[0]}.`;
}

async function list(): Promise<number> {
  const json = flag("json");
  const session = await openSession({ port: port() }).catch((error: unknown) => {
    const message = errorMessage(error);
    console.error(message);
    if (json) emitJson({ ok: false, error: message });
    return null;
  });
  if (!session) return 2;
  try {
    const tools = session.info.tools;
    if (json) {
      emitJson(tools);
      return 0;
    }
    const sorted = [...tools].sort((a, b) => a.name.localeCompare(b.name));
    console.log(`${tools.length} tools (${session.info.version}, build ${session.info.build})\n`);
    console.log(sorted.map(formatRow).join("\n"));
    return 0;
  } finally {
    session.close();
  }
}

async function call(): Promise<number> {
  const json = flag("json");
  const positional = positionals();
  const name = positional[1];
  if (!name) {
    console.error(
      "usage: bun run agent:call <tool> [json-args]\nrun: bun run agent:list to see the catalog",
    );
    if (json) emitJson({ ok: false, tool: null, error: "missing tool name" });
    return 1;
  }
  const rawArgs = positional[2] ?? "{}";
  let args: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(rawArgs);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      console.error(`agent:call: arguments must be a JSON object, got: ${rawArgs}`);
      if (json) emitJson({ ok: false, tool: name, error: "arguments must be a JSON object" });
      return 1;
    }
    args = parsed as Record<string, unknown>;
  } catch {
    console.error(`agent:call: arguments are not valid JSON: ${rawArgs}`);
    if (json) emitJson({ ok: false, tool: name, error: "arguments are not valid JSON" });
    return 1;
  }

  const timeoutMs = Number(arg("timeout", "15000"));
  let sessionFailure: string | null = null;
  const session = await openSession({ port: port(), timeoutMs }).catch((error: unknown) => {
    const message = errorMessage(error);
    sessionFailure = message;
    console.error(message);
    return error instanceof AgentSessionError && error.env ? "env" : "fail";
  });
  if (session === "env" || session === "fail") {
    if (json) emitJson({ ok: false, tool: name, error: sessionFailure ?? "session unavailable" });
    return session === "env" ? 2 : 1;
  }

  try {
    const started = Date.now();
    // An unknown tool is the registry's error to report: it lists every valid
    // name, so a caller-side pre-check would be a second, drifting copy.
    const result = await session.tryCall(name, args);
    const elapsed = Date.now() - started;
    const output = JSON.stringify(result, null, flag("raw") ? 1 : 2);
    console.log(output);
    if (!flag("quiet")) {
      process.stderr.write(`[agent:call] ${name} ${elapsed}ms ${output.length}B\n`);
    }
    return result.ok ? 0 : 1;
  } catch (error) {
    const message = errorMessage(error);
    console.error(`agent:call: ${message}`);
    if (json) emitJson({ ok: false, tool: name, error: message });
    return 1;
  } finally {
    session.close();
  }
}

async function witness(): Promise<number> {
  const json = flag("json");
  const activeInstance = getActiveDevInstance(arg("instance"));
  const defaultOut = activeInstance ? activeInstance.artifactDir : "/tmp/basalt-witness";
  const out = arg("out") || defaultOut;
  const seconds = Number(arg("seconds", "5"));
  const maxWidth = Number(arg("max-width", "1280"));
  if (!Number.isFinite(seconds) || seconds <= 0) {
    const message = "agent:witness: --seconds must be a positive number";
    console.error(message);
    if (json) emitJson({ ok: false, error: message });
    return 1;
  }
  if (!Number.isFinite(maxWidth) || maxWidth <= 0) {
    const message = "agent:witness: --max-width must be a positive number";
    console.error(message);
    if (json) emitJson({ ok: false, error: message });
    return 1;
  }

  const session = await openSession({ port: port() }).catch((error: unknown) => {
    const message = errorMessage(error);
    console.error(message);
    if (json) emitJson({ ok: false, error: message });
    return null;
  });
  if (!session) return 2;

  const log = json ? console.error : console.log;
  try {
    const recording = record(session.cdp, {
      outDir: out,
      maxDurationMs: seconds * 1_000,
      maxWidth,
      keepFrames: flag("keep-frames"),
    });
    // Ctrl-C ends the recording early but still encodes what was captured;
    // a second Ctrl-C is an escape hatch if the encoder itself hangs.
    let interrupted = false;
    const onInterrupt = () => {
      if (interrupted) process.exit(130);
      interrupted = true;
      void recording.stop();
    };
    process.on("SIGINT", onInterrupt);
    log(`[witness] recording ${seconds}s to ${out} (Ctrl-C to finish early)`);
    const result = await recording.done;
    process.off("SIGINT", onInterrupt);
    if (json) {
      emitJson({ ok: true, ...result });
    } else {
      console.log(
        `wrote ${result.video} (${result.bytes} B, ${result.frameCount} frames, ` +
          `${result.captureRate.toFixed(1)} fps, gap ${result.largestGapMs}ms, ${result.stopReason})`,
      );
      console.log(`poster ${result.poster}`);
      console.log(`report ${result.report}`);
      if (result.stopReason === "duration-cap") console.log(capStopMessage(seconds));
    }
    return 0;
  } catch (error) {
    const message = errorMessage(error);
    console.error(`agent:witness: ${message}`);
    if (json) emitJson({ ok: false, error: message });
    return 1;
  } finally {
    session.close();
  }
}

async function screenshot(): Promise<number> {
  const json = flag("json");
  const fail = (message: string): number => {
    console.error(`agent:screenshot: ${message}`);
    if (json) emitJson({ ok: false, error: message });
    return 1;
  };
  const selector = arg("selector");
  const surface = selector ? undefined : (arg("surface") ?? "window");
  if (surface !== undefined && !(SCREENSHOT_SURFACES as readonly string[]).includes(surface)) {
    return fail(
      `unknown surface "${surface}"; valid: ${SCREENSHOT_SURFACES.join(", ")}`,
    );
  }
  let clip: Box | undefined;
  try {
    const rawClip = arg("clip");
    if (rawClip) clip = parseClip(rawClip);
  } catch (error) {
    return fail(errorMessage(error));
  }
  let viewport: { width: number; height: number } | undefined;
  try {
    const rawViewport = arg("viewport");
    if (rawViewport) viewport = parseViewport(rawViewport);
  } catch (error) {
    return fail(errorMessage(error));
  }
  let dpr: number | undefined;
  const rawDpr = arg("dpr");
  if (rawDpr !== undefined) {
    dpr = Number(rawDpr);
    if (!Number.isFinite(dpr) || dpr <= 0) {
      return fail("--dpr must be a positive number");
    }
  }
  let strips: number | undefined;
  const rawStrips = arg("strips");
  if (rawStrips !== undefined) {
    strips = Number(rawStrips);
    if (!Number.isInteger(strips) || strips <= 0) {
      return fail("--strips must be a positive integer");
    }
  }
  const defaultScale = dpr !== undefined ? "1" : surface === "window" || surface === undefined ? (selector ? "2" : "1") : "2";
  const scale = Number(arg("scale", defaultScale));
  const margin = Number(arg("margin", "12"));
  if (!Number.isFinite(scale) || scale <= 0) {
    return fail("--scale must be a positive number");
  }
  if (!Number.isFinite(margin) || margin < 0) {
    return fail("--margin must be a non-negative number");
  }
  const settle = flag("settle");
  const activeInstance = getActiveDevInstance(arg("instance"));
  const surfaceLabel = selector ? "selector" : (surface ?? "window");
  const out =
    arg("out") ||
    (activeInstance
      ? path.join(activeInstance.artifactDir, `${surfaceLabel}.png`)
      : resolveArtifactPath(`screenshot-${surfaceLabel}.png`));

  const session = await openSession({ port: port() }).catch((error: unknown) => {
    const message = errorMessage(error);
    console.error(message);
    if (json) emitJson({ ok: false, error: message });
    return null;
  });
  if (!session) return 2;

  try {
    if (!settle) {
      await session.cdp.evaluate(
        `new Promise((resolve) => {
          let done = false;
          const fin = () => { if (!done) { done = true; resolve(true); } };
          requestAnimationFrame(fin);
          setTimeout(fin, 80);
        })`,
        { awaitPromise: true, timeoutMs: 2_000 },
      );
    }
    const result = await captureScreenshot(session.cdp, out, {
      surface: selector ? undefined : surface,
      selector,
      clip,
      viewport,
      dpr,
      settle,
      scale,
      margin,
      strips,
    });
    if (json) {
      emitJson({
        ...result,
        surface: selector ? null : surface,
        selector: selector ?? null,
        scale,
      });
    } else {
      console.log(
        `wrote ${result.path} (${result.bytes} B, ${result.width}x${result.height} px, clip ${Math.round(result.clip.width)}x${Math.round(result.clip.height)} @${scale}x${dpr ? ` dpr ${dpr}` : ""}, ${selector ? `selector ${selector}` : `surface ${surface}`})`,
      );
    }
    return 0;
  } catch (error) {
    const message = errorMessage(error);
    console.error(`agent:screenshot: ${message}`);
    if (json) emitJson({ ok: false, error: message });
    return 1;
  } finally {
    session.close();
  }
}

const command = process.argv[2];
const runners: Record<string, () => Promise<number>> = {
  doctor,
  list,
  call,
  screenshot,
  witness,
};
const runner = command === undefined ? undefined : runners[command];
if (!runner) {
  console.error("usage: bun scripts/agent/ctl.ts <doctor|list|call|screenshot|witness> [args]");
  process.exit(1);
}
process.exit(await runner());
