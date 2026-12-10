#!/usr/bin/env bun
/**
 * `agent:doctor | list | call | witness` — the one agent CLI door.
 * Agents use this instead of writing CDP: exit 0 usable, 1 tool failure, 2 env not ready.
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
import { agentPortResolutionLines, findWorktreeRoot, resolveArtifactPath } from "./instance";
import { captureSurface, SCREENSHOT_SURFACES } from "./screenshot";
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

async function doctor(): Promise<number> {
  let cdpPort: number;
  try {
    cdpPort = port();
  } catch (err) {
    console.error(`agent:doctor: ${err instanceof Error ? err.message : String(err)}`);
    return 2;
  }
  const lines: string[] = [];
  const red: string[] = [];

  lines.push(`port          ${cdpPort}`);
  const activeInstance = getActiveDevInstance(arg("instance"));
  const envPortRaw = Number(process.env.BASALT_CDP_PORT);
  lines.push(
    ...agentPortResolutionLines({
      port: cdpPort,
      explicitPort: Number(arg("port")) || undefined,
      envPort: Number.isFinite(envPortRaw) && envPortRaw > 0 ? envPortRaw : undefined,
      marker: activeInstance,
      worktree: findWorktreeRoot(),
      explicitInstanceId: arg("instance") ?? process.env.BASALT_INSTANCE_ID,
      defaultPort: DEFAULT_PORT,
    }),
  );
  if (activeInstance) {
    lines.push(`instance      ${activeInstance.id}`);
    lines.push(`mode          agent`);
    lines.push(`worktree      ${activeInstance.worktree}`);
  } else {
    lines.push(`mode          dev`);
  }
  // ffmpeg is optional, so this is a warning line and not part of `red`.
  const ffmpeg = findFfmpeg();
  lines.push(
    `ffmpeg        ${ffmpeg ? `available (${ffmpeg})` : `missing — ${ffmpegMissingMessage()}`}`,
  );

  let cdp: Cdp | null = null;
  try {
    cdp = await connect({ port: cdpPort, waitMs: 1_500 });
    lines.push(`app           running (target ${cdp.target.id || "?"} ${cdp.target.url})`);
  } catch (error) {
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
    lines.push(...red);
    lines.push(`verdict       unusable (${error instanceof Error ? error.message : String(error)})`);
    console.log(lines.join("\n"));
    return 2;
  }

  try {
    const registry = await waitForRegistry(cdp);
    if (registry.state === "present") {
      const count = registry.info.tools.length;
      lines.push(`registry      present (${registry.info.version})`);
      lines.push(`build         ${registry.info.build}`);
      lines.push(`tools         ${count}`);
      lines.push(`mutate        ${registry.info.mutate ? "enabled" : "disabled (read-only)"}`);
      if (count === 0) red.push("tools         0 tools registered");
    } else if (registry.state === "absent") {
      red.push(
        "registry      absent — this build has no agent tools (release build, or the install gate did not run)",
      );
    } else {
      red.push(`registry      ${registry.reason}`);
    }
  } finally {
    cdp.close();
  }

  if (red.length > 0) {
    lines.push(...red);
    lines.push("verdict       unusable");
    console.log(lines.join("\n"));
    return 2;
  }
  lines.push("verdict       usable");
  console.log(lines.join("\n"));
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
  const session = await openSession({ port: port() }).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    return null;
  });
  if (!session) return 2;
  try {
    const tools = session.info.tools;
    if (flag("json")) {
      console.log(JSON.stringify(tools, null, 2));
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
  const positional = positionals();
  const name = positional[1];
  if (!name) {
    console.error(
      "usage: bun run agent:call <tool> [json-args]\nrun: bun run agent:list to see the catalog",
    );
    return 1;
  }
  const rawArgs = positional[2] ?? "{}";
  let args: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(rawArgs);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      console.error(`agent:call: arguments must be a JSON object, got: ${rawArgs}`);
      return 1;
    }
    args = parsed as Record<string, unknown>;
  } catch {
    console.error(`agent:call: arguments are not valid JSON: ${rawArgs}`);
    return 1;
  }

  const timeoutMs = Number(arg("timeout", "15000"));
  const session = await openSession({ port: port(), timeoutMs }).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    return error instanceof AgentSessionError && error.env ? "env" : "fail";
  });
  if (session === "env" || session === "fail") return session === "env" ? 2 : 1;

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
    console.error(`agent:call: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  } finally {
    session.close();
  }
}

async function witness(): Promise<number> {
  const activeInstance = getActiveDevInstance(arg("instance"));
  const defaultOut = activeInstance ? activeInstance.artifactDir : "/tmp/basalt-witness";
  const out = arg("out") || defaultOut;
  const seconds = Number(arg("seconds", "5"));
  const maxWidth = Number(arg("max-width", "1280"));
  if (!Number.isFinite(seconds) || seconds <= 0) {
    console.error("agent:witness: --seconds must be a positive number");
    return 1;
  }
  if (!Number.isFinite(maxWidth) || maxWidth <= 0) {
    console.error("agent:witness: --max-width must be a positive number");
    return 1;
  }

  const session = await openSession({ port: port() }).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    return null;
  });
  if (!session) return 2;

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
    console.log(`[witness] recording ${seconds}s to ${out} (Ctrl-C to finish early)`);
    const result = await recording.done;
    process.off("SIGINT", onInterrupt);
    console.log(
      `wrote ${result.video} (${result.bytes} B, ${result.frameCount} frames, ` +
        `${result.captureRate.toFixed(1)} fps, gap ${result.largestGapMs}ms, ${result.stopReason})`,
    );
    console.log(`poster ${result.poster}`);
    console.log(`report ${result.report}`);
    if (result.stopReason === "duration-cap") console.log(capStopMessage(seconds));
    return 0;
  } catch (error) {
    console.error(`agent:witness: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  } finally {
    session.close();
  }
}

async function screenshot(): Promise<number> {
  const surface = arg("surface") ?? "window";
  if (!(SCREENSHOT_SURFACES as readonly string[]).includes(surface)) {
    console.error(
      `agent:screenshot: unknown surface "${surface}"; valid: ${SCREENSHOT_SURFACES.join(", ")}`,
    );
    return 1;
  }
  const defaultScale = surface === "window" ? "1" : "2";
  const scale = Number(arg("scale", defaultScale));
  const margin = Number(arg("margin", "12"));
  if (!Number.isFinite(scale) || scale <= 0) {
    console.error("agent:screenshot: --scale must be a positive number");
    return 1;
  }
  if (!Number.isFinite(margin) || margin < 0) {
    console.error("agent:screenshot: --margin must be a non-negative number");
    return 1;
  }
  const activeInstance = getActiveDevInstance(arg("instance"));
  const out =
    arg("out") ||
    (activeInstance
      ? path.join(activeInstance.artifactDir, `${surface}.png`)
      : resolveArtifactPath(`screenshot-${surface}.png`));

  const session = await openSession({ port: port() }).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    return null;
  });
  if (!session) return 2;

  try {
    await session.cdp.send("Page.bringToFront").catch(() => undefined);
    await session.cdp.evaluate(
      `new Promise((resolve) => {
        let done = false;
        const fin = () => { if (!done) { done = true; resolve(true); } };
        requestAnimationFrame(fin);
        setTimeout(fin, 80);
      })`,
      { awaitPromise: true, timeoutMs: 2_000 },
    );
    const result = await captureSurface(session.cdp, surface, out, { scale, margin });
    if (flag("json")) {
      console.log(JSON.stringify({ ...result, surface, scale }, null, 2));
    } else {
      console.log(
        `wrote ${result.path} (${result.bytes} B, ${Math.round(result.clip.width)}x${Math.round(result.clip.height)} @${scale}x, surface ${surface})`,
      );
    }
    return 0;
  } catch (error) {
    console.error(`agent:screenshot: ${error instanceof Error ? error.message : String(error)}`);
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
