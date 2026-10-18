/**
 * scripts/cdp.ts
 *
 * CLI to inspect, profile, and debug Basalt's CEF runtime via Chrome DevTools Protocol (CDP).
 * Connects directly to port 9222 (enabled in debug builds).
 *
 * Usage:
 *   bun scripts/cdp.ts status
 *   bun scripts/cdp.ts metrics
 *   bun scripts/cdp.ts profile [seconds] [output.cpuprofile]
 *   bun scripts/cdp.ts pointer [x] [y]
 *   bun scripts/cdp.ts eval "<expression>"
 *   bun scripts/cdp.ts screenshot [path]
 *   bun scripts/cdp.ts errors
 */

interface Target {
  id: string;
  title: string;
  type: string;
  url: string;
  webSocketDebuggerUrl?: string;
}

interface CDPResponse<T = unknown> {
  id: number;
  result?: T;
  error?: {
    code: number;
    message: string;
    data?: string;
  };
}

interface EvaluateResult {
  result?: {
    type: string;
    value?: unknown;
    description?: string;
  };
  exceptionDetails?: {
    text: string;
    exception?: {
      description?: string;
    };
  };
}

interface ScreenshotResult {
  data: string;
}

interface PerformanceMetric {
  name: string;
  value: number;
}

interface MetricsResult {
  metrics: PerformanceMetric[];
}

interface ProfileResult {
  profile: unknown;
}

const CDP_PORT = process.env.CDP_PORT || "9222";
const BASE_URL = `http://127.0.0.1:${CDP_PORT}`;

async function getTargets(): Promise<Target[]> {
  try {
    const res = await fetch(`${BASE_URL}/json/list`, { signal: AbortSignal.timeout(2000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as Target[];
  } catch {
    console.error(`\x1b[31m[CDP Error]\x1b[0m Cannot connect to CEF on ${BASE_URL}.`);
    console.error(`Ensure Basalt is running with debug mode: bun run dev`);
    process.exit(1);
  }
}

function findBasaltTarget(targets: Target[]): Target {
  const page = targets.find((t) => t.type === "page" && (t.url.includes("localhost") || t.url.includes("tauri") || t.title.includes("Basalt") || targets.length === 1));
  if (!page || !page.webSocketDebuggerUrl) {
    console.error(`\x1b[31m[CDP Error]\x1b[0m No active Basalt webview target found in:`, targets);
    process.exit(1);
  }
  return page;
}

class CDPClient {
  private ws: WebSocket;
  private msgId = 0;
  private pending = new Map<number, { resolve: (res: unknown) => void; reject: (err: Error) => void }>();

  private constructor(ws: WebSocket) {
    this.ws = ws;
  }

  static async connect(wsUrl: string): Promise<CDPClient> {
    const { promise, resolve, reject } = Promise.withResolvers<CDPClient>();
    const ws = new WebSocket(wsUrl);
    const timer = setTimeout(() => reject(new Error("WebSocket timeout connecting to CDP")), 3000);

    ws.onopen = () => {
      clearTimeout(timer);
      const client = new CDPClient(ws);
      ws.onmessage = (event) => {
        const raw = typeof event.data === "string" ? event.data : event.data.toString();
        client.onMessage(JSON.parse(raw) as CDPResponse);
      };
      resolve(client);
    };

    ws.onerror = (e) => {
      clearTimeout(timer);
      reject(new Error(`WebSocket error: ${String(e)}`));
    };

    return promise;
  }

  private onMessage(msg: CDPResponse) {
    if (msg.id && this.pending.has(msg.id)) {
      const p = this.pending.get(msg.id)!;
      this.pending.delete(msg.id);
      if (msg.error) {
        p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      } else {
        p.resolve(msg.result);
      }
    }
  }

  async send<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    const id = ++this.msgId;
    const { promise, resolve, reject } = Promise.withResolvers<unknown>();
    this.pending.set(id, { resolve, reject });
    this.ws.send(JSON.stringify({ id, method, params }));
    return (await promise) as T;
  }

  async evaluate(expression: string): Promise<unknown> {
    const res = await this.send<EvaluateResult>("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
    }
    return res.result?.value;
  }

  close() {
    this.ws.close();
  }
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);

  if (!cmd || cmd === "--help" || cmd === "-h") {
    console.log(`
Basalt Performance & Diagnostics CLI (CDP)
Usage:
  bun scripts/cdp.ts status                          Check webview connectivity & page titles
  bun scripts/cdp.ts metrics                         Read live V8 / DOM performance metrics (heap, layouts, nodes)
  bun scripts/cdp.ts profile [seconds] [file.cpuprofile]  Record V8 CPU profile (hot paths, slow functions)
  bun scripts/cdp.ts pointer [x] [y]                 Inspect topmost DOM element capturing clicks (pointer traps)
  bun scripts/cdp.ts eval "<expression>"             Evaluate JavaScript expression in Basalt webview
  bun scripts/cdp.ts screenshot [path]               Capture webview screenshot (default: /tmp/basalt.png)
  bun scripts/cdp.ts errors                          Check for uncaught errors / console exceptions
`);
    process.exit(0);
  }

  const targets = await getTargets();

  if (cmd === "status") {
    console.log(`\x1b[32m[CDP Online]\x1b[0m Connected to CEF on port ${CDP_PORT}`);
    console.log(`Found ${targets.length} target(s):`);
    for (const t of targets) {
      console.log(`  - [${t.type}] "${t.title}" (${t.url})`);
    }
    return;
  }

  const target = findBasaltTarget(targets);
  const client = await CDPClient.connect(target.webSocketDebuggerUrl!);

  try {
    if (cmd === "metrics") {
      await client.send("Performance.enable");
      const res = await client.send<MetricsResult>("Performance.getMetrics");
      console.log("\x1b[36m=== Basalt Runtime Performance Metrics ===\x1b[0m");
      const summary: Record<string, string | number> = {};
      for (const m of res.metrics) {
        if (m.name.includes("JSHeapUsedSize")) {
          summary["JS Heap Used"] = `${(m.value / 1024 / 1024).toFixed(2)} MB`;
        } else if (m.name.includes("JSHeapTotalSize")) {
          summary["JS Heap Total"] = `${(m.value / 1024 / 1024).toFixed(2)} MB`;
        } else if (m.name.includes("Nodes")) {
          summary["DOM Nodes"] = m.value;
        } else if (m.name.includes("LayoutCount")) {
          summary["Layout Reflows"] = m.value;
        } else if (m.name.includes("RecalcStyleCount")) {
          summary["Style Recalcs"] = m.value;
        } else if (m.name.includes("TaskDuration")) {
          summary["Total Task Duration"] = `${m.value.toFixed(3)}s`;
        } else if (m.name.includes("ScriptDuration")) {
          summary["Total Script Duration"] = `${m.value.toFixed(3)}s`;
        }
      }
      console.table(summary);
    } else if (cmd === "profile") {
      const durationSec = Number(args[0] || "3");
      const dest = args[1] || "/tmp/basalt.cpuprofile";

      console.log(`\x1b[32m[CPU Profiler]\x1b[0m Starting V8 profiler for ${durationSec}s...`);
      await client.send("Profiler.enable");
      await client.send("Profiler.start");

      const { promise, resolve } = Promise.withResolvers<void>();
      setTimeout(resolve, durationSec * 1000);
      await promise;

      const res = await client.send<ProfileResult>("Profiler.stop");
      await Bun.write(dest, JSON.stringify(res.profile, null, 2));
      await client.send("Profiler.disable");

      console.log(`\x1b[32m[CPU Profile Saved]\x1b[0m ${dest}`);
      console.log(`Load this in Chrome DevTools (Performance tab) or speedscope.app to inspect hot paths.`);
    } else if (cmd === "eval") {
      const expr = args.join(" ");
      if (!expr) {
        console.error("Missing expression to evaluate.");
        process.exit(1);
      }
      const val = await client.evaluate(expr);
      console.log(val);
    } else if (cmd === "pointer") {
      const inspectCode = `
        (() => {
          const x = ${args[0] ?? "window.innerWidth / 2"};
          const y = ${args[1] ?? "window.innerHeight / 2"};
          const el = document.elementFromPoint(x, y);
          if (!el) return { error: "No element found at coordinate", x, y };
          const rect = el.getBoundingClientRect();
          const comp = window.getComputedStyle(el);
          return {
            coordinate: { x, y },
            tag: el.tagName.toLowerCase(),
            id: el.id || null,
            className: el.className || null,
            pointerEvents: comp.pointerEvents,
            zIndex: comp.zIndex,
            position: comp.position,
            opacity: comp.opacity,
            dimensions: { width: rect.width, height: rect.height, top: rect.top, left: rect.left },
            isFullScreenOverlay: rect.width >= window.innerWidth && rect.height >= window.innerHeight,
            outerHTMLSnippet: el.outerHTML.slice(0, 300)
          };
        })()
      `;
      const res = (await client.evaluate(inspectCode)) as {
        isFullScreenOverlay?: boolean;
        pointerEvents?: string;
      };
      console.log(JSON.stringify(res, null, 2));
      if (res.isFullScreenOverlay && res.pointerEvents !== "none") {
        console.warn(`\n\x1b[33m[WARNING]\x1b[0m Top element is a FULL-SCREEN OVERLAY with pointer-events: ${res.pointerEvents}! This will block clicks across the entire app.`);
      }
    } else if (cmd === "screenshot") {
      const dest = args[0] || "/tmp/basalt.png";
      await client.send("Page.enable");
      const res = await client.send<ScreenshotResult>("Page.captureScreenshot", { format: "png" });
      await Bun.write(dest, Buffer.from(res.data, "base64"));
      console.log(`\x1b[32m[Screenshot saved]\x1b[0m ${dest}`);
    } else if (cmd === "errors") {
      const logs = await client.evaluate(`
        window.__BASALT_CAUGHT_ERRORS__ || []
      `);
      console.log(logs);
    } else {
      console.error(`Unknown command: ${cmd}`);
      process.exit(1);
    }
  } finally {
    client.close();
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error("\x1b[31m[Error]\x1b[0m", message);
  process.exit(1);
});
