/**
 * The one Chromium DevTools Protocol client for repo scripts: target selection,
 * sends with timeout cleanup, evaluation with exceptions surfaced. Bun runtime.
 */

export const DEFAULT_PORT = 9222;

/** How long to keep polling `/json` for a target before giving up. */
const DEFAULT_WAIT_MS = 15_000;
/** Per-send protocol timeout. */
const DEFAULT_SEND_TIMEOUT_MS = 15_000;

export interface CdpTarget {
  id: string;
  type: string;
  url: string;
  webSocketDebuggerUrl: string;
}

export interface ConnectOptions {
  /** Devtools port. Defaults to `BASALT_CDP_PORT` then 9222. */
  port?: number;
  /**
   * `page` attaches to the renderer; `browser` attaches to the browser target
   * from `/json/version`, which is required for `SystemInfo.*`, `HeapProfiler.*`
   * and anything else that is not frame-scoped.
   */
  kind?: "page" | "browser";
  /** Keep only targets whose URL contains this substring. */
  urlIncludes?: string;
  /** Poll `/json` until a target appears. 0 disables the wait. */
  waitMs?: number;
}

export interface EvaluateOptions {
  awaitPromise?: boolean;
  returnByValue?: boolean;
  /** Milliseconds before the send times out. */
  timeoutMs?: number;
}

export type ConsoleEventKind = "exception" | "console-error" | "log";

export interface ConsoleEvent {
  kind: ConsoleEventKind;
  level?: string;
  text: string;
  timestamp?: number;
  url?: string;
  lineNumber?: number;
  columnNumber?: number;
}

export interface Cdp {
  readonly port: number;
  readonly target: CdpTarget;
  readonly ws: WebSocket;
  /** Send and resolve the protocol `result`. Rejects on protocol error or timeout. */
  send<T = unknown>(
    method: string,
    params?: Record<string, unknown>,
    timeoutMs?: number,
  ): Promise<T>;
  /** `Runtime.evaluate` by value. Rejects when the renderer threw. */
  evaluate<T = unknown>(
    expression: string,
    options?: EvaluateOptions,
  ): Promise<T>;
  /** Subscribe to a protocol event (`method`). Returns an unsubscribe function. */
  on(method: string, handler: (params: Record<string, unknown>) => void): () => void;
  /** Recent renderer exceptions and console/log errors in capture order. */
  consoleTail(limit?: number): ConsoleEvent[];
  /** Clear the per-connection console/exception ring buffer. */
  clearConsole(): void;
  /** Close the socket; pending sends reject with `CDP socket closed`. */
  close(): void;
}

export const CONSOLE_RING_LIMIT = 200;

function remoteObjectText(arg: Record<string, unknown> | undefined): string {
  if (!arg) return "";
  if (arg.type === "string" && typeof arg.value === "string") return arg.value;
  if (typeof arg.value === "string") return arg.value;
  if (typeof arg.value === "number" || typeof arg.value === "boolean") return String(arg.value);
  if (typeof arg.description === "string") return arg.description;
  if (typeof arg.unserializableValue === "string") return arg.unserializableValue;
  if (arg.value !== undefined) {
    try {
      return JSON.stringify(arg.value);
    } catch {
      return String(arg.value);
    }
  }
  return String(arg.type ?? "unknown");
}

export function parseConsoleEvent(
  method: string,
  params: Record<string, unknown>,
): ConsoleEvent | null {
  if (method === "Runtime.exceptionThrown") {
    const details = (params.exceptionDetails ?? {}) as Record<string, unknown>;
    const exception = (details.exception ?? {}) as Record<string, unknown>;
    const text =
      (typeof exception.description === "string" && exception.description) ||
      (typeof details.text === "string" && details.text) ||
      "uncaught exception";
    return {
      kind: "exception",
      text,
      timestamp: typeof details.timestamp === "number" ? details.timestamp : undefined,
      url: typeof details.url === "string" ? details.url : undefined,
      lineNumber: typeof details.lineNumber === "number" ? details.lineNumber : undefined,
      columnNumber:
        typeof details.columnNumber === "number" ? details.columnNumber : undefined,
    };
  }
  if (method === "Runtime.consoleAPICalled") {
    const type = typeof params.type === "string" ? params.type : "log";
    if (type !== "error" && type !== "assert") return null;
    const args = Array.isArray(params.args) ? (params.args as Record<string, unknown>[]) : [];
    const stack = (params.stackTrace ?? {}) as Record<string, unknown>;
    const frame = Array.isArray(stack.callFrames)
      ? (stack.callFrames[0] as Record<string, unknown> | undefined)
      : undefined;
    return {
      kind: "console-error",
      level: type,
      text: args.map((arg) => remoteObjectText(arg)).join(" "),
      timestamp: typeof params.timestamp === "number" ? params.timestamp : undefined,
      url: typeof frame?.url === "string" ? frame.url : undefined,
      lineNumber: typeof frame?.lineNumber === "number" ? frame.lineNumber : undefined,
      columnNumber: typeof frame?.columnNumber === "number" ? frame.columnNumber : undefined,
    };
  }
  if (method === "Log.entryAdded") {
    const entry = (params.entry ?? {}) as Record<string, unknown>;
    const level = typeof entry.level === "string" ? entry.level : "info";
    return {
      kind: "log",
      level,
      text: typeof entry.text === "string" ? entry.text : "",
      timestamp: typeof entry.timestamp === "number" ? entry.timestamp : undefined,
      url: typeof entry.url === "string" ? entry.url : undefined,
      lineNumber: typeof entry.lineNumber === "number" ? entry.lineNumber : undefined,
    };
  }
  return null;
}

/** Bounded ring buffer for renderer exceptions and console/log errors. */
export class ConsoleRing {
  private readonly events: ConsoleEvent[] = [];

  constructor(private readonly limit: number = CONSOLE_RING_LIMIT) {}

  record(method: string, params: Record<string, unknown>): void {
    const event = parseConsoleEvent(method, params);
    if (!event) return;
    this.events.push(event);
    if (this.events.length > this.limit) {
      this.events.splice(0, this.events.length - this.limit);
    }
  }

  tail(limit = 50): ConsoleEvent[] {
    const count = Math.max(0, Math.floor(limit));
    if (count === 0) return [];
    return this.events.slice(-count);
  }

  clear(): void {
    this.events.length = 0;
  }
}

function sleep(ms: number): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
}

async function fetchJson<T>(url: string, timeoutMs: number): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function isUsableTarget(value: unknown): value is CdpTarget {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.webSocketDebuggerUrl === "string" &&
    candidate.webSocketDebuggerUrl.length > 0 &&
    typeof candidate.type === "string"
  );
}

/** Renderer target selection. Devtools fronts are never the app. */
function pickPage(targets: unknown[], urlIncludes?: string): CdpTarget | null {
  const candidates = targets.filter(isUsableTarget).filter((target) => {
    if (target.type !== "page") return false;
    const url = typeof target.url === "string" ? target.url : "";
    if (url.startsWith("devtools://")) return false;
    return urlIncludes === undefined || url.includes(urlIncludes);
  });
  const first = candidates[0];
  if (!first) return null;
  return {
    id: String(first.id ?? ""),
    type: first.type,
    url: String(first.url ?? ""),
    webSocketDebuggerUrl: first.webSocketDebuggerUrl,
  };
}

async function resolveTarget(options: ConnectOptions & { port: number }): Promise<CdpTarget> {
  const { port } = options;
  const kind = options.kind ?? "page";
  const waitMs = options.waitMs ?? DEFAULT_WAIT_MS;
  const deadline = Date.now() + waitMs;
  const endpoint = `http://127.0.0.1:${port}`;

  for (;;) {
    if (kind === "browser") {
      const version = await fetchJson<Record<string, unknown>>(
        `${endpoint}/json/version`,
        1_000,
      );
      const socketUrl = version?.webSocketDebuggerUrl;
      if (typeof socketUrl === "string" && socketUrl.length > 0) {
        return {
          id: "browser",
          type: "browser",
          url: String(version?.Browser ?? ""),
          webSocketDebuggerUrl: socketUrl,
        };
      }
    } else {
      const list = await fetchJson<unknown[]>(`${endpoint}/json/list`, 1_000);
      const target = Array.isArray(list)
        ? pickPage(list, options.urlIncludes)
        : null;
      if (target) return target;
    }
    if (Date.now() >= deadline) break;
    await sleep(250);
  }

  throw new Error(
    `No CDP ${kind} target on ${endpoint} — start the app with CDP enabled ` +
      `(bun run dev opens ${DEFAULT_PORT}; BASALT_CDP_PORT overrides)`,
  );
}

interface PendingSend {
  resolve: (message: Record<string, unknown>) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

async function attachTarget(port: number, target: CdpTarget): Promise<Cdp> {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  const pending = new Map<number, PendingSend>();
  const listeners = new Map<string, Set<(params: Record<string, unknown>) => void>>();
  let nextId = 0;
  let closed = false;

  ws.onmessage = (event: MessageEvent) => {
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(String(event.data)) as Record<string, unknown>;
    } catch {
      return;
    }
    const id = message.id;
    if (typeof id === "number") {
      const entry = pending.get(id);
      if (!entry) return;
      // Clear the timer and drop the entry on every reply, success or error:
      // leaving either behind is what kept the old clients' processes alive.
      pending.delete(id);
      clearTimeout(entry.timer);
      entry.resolve(message);
      return;
    }
    const method = message.method;
    if (typeof method !== "string") return;
    const handlers = listeners.get(method);
    if (!handlers) return;
    const params = (message.params ?? {}) as Record<string, unknown>;
    for (const handler of handlers) handler(params);
  };

  const opened = Promise.withResolvers<void>();
  ws.onopen = () => opened.resolve();
  ws.onerror = () => opened.reject(new Error(`CDP websocket failed for ${target.url}`));
  await opened.promise;

  const failAll = (reason: string) => {
    for (const [id, entry] of pending) {
      pending.delete(id);
      clearTimeout(entry.timer);
      entry.reject(new Error(reason));
    }
  };

  ws.onclose = () => {
    closed = true;
    failAll("CDP socket closed");
  };
  ws.onerror = () => failAll("CDP socket error");

  const sendRaw = (
    method: string,
    params: Record<string, unknown> = {},
    timeoutMs = DEFAULT_SEND_TIMEOUT_MS,
  ): Promise<Record<string, unknown>> => {
    if (closed) return Promise.reject(new Error("CDP socket closed"));
    const id = ++nextId;
    const { promise, resolve, reject } = Promise.withResolvers<Record<string, unknown>>();
    const timer = setTimeout(() => {
      if (!pending.delete(id)) return;
      reject(new Error(`CDP timeout: ${method} (${timeoutMs}ms)`));
    }, timeoutMs);
    pending.set(id, { resolve, reject, timer });
    try {
      ws.send(JSON.stringify({ id, method, params }));
    } catch (error) {
      pending.delete(id);
      clearTimeout(timer);
      reject(error instanceof Error ? error : new Error(String(error)));
    }
    return promise;
  };

  const send: Cdp["send"] = async <T = unknown>(
    method: string,
    params: Record<string, unknown> = {},
    timeoutMs?: number,
  ): Promise<T> => {
    const message = await sendRaw(method, params, timeoutMs);
    const error = message.error;
    if (typeof error === "object" && error !== null) {
      const detail = error as Record<string, unknown>;
      throw new Error(
        `CDP error on ${method}: ${String(detail.message ?? JSON.stringify(detail))}`,
      );
    }
    return message.result as T;
  };

  const evaluate: Cdp["evaluate"] = async <T = unknown>(
    expression: string,
    evaluateOptions: EvaluateOptions = {},
  ): Promise<T> => {
    const result = await send<{
      result?: { value?: T };
      exceptionDetails?: { exception?: { description?: string }; text?: string };
    }>(
      "Runtime.evaluate",
      {
        expression,
        awaitPromise: evaluateOptions.awaitPromise ?? true,
        returnByValue: evaluateOptions.returnByValue ?? true,
      },
      evaluateOptions.timeoutMs,
    );
    const thrown = result?.exceptionDetails;
    if (thrown) {
      // A thrown expression must never look like an empty result: that is how
      // "undefined" reads as "no bug" to whoever parses this output.
      const description = thrown.exception?.description ?? thrown.text ?? "unknown error";
      throw new Error(`Renderer evaluation failed: ${description}`);
    }
    return result?.result?.value as T;
  };

  const on: Cdp["on"] = (method, handler) => {
    const set = listeners.get(method) ?? new Set();
    set.add(handler);
    listeners.set(method, set);
    return () => {
      set.delete(handler);
      if (set.size === 0) listeners.delete(method);
    };
  };

  const consoleRing = new ConsoleRing();
  const recordConsole = (method: string) => (params: Record<string, unknown>) => {
    consoleRing.record(method, params);
  };
  on("Runtime.exceptionThrown", recordConsole("Runtime.exceptionThrown"));
  on("Runtime.consoleAPICalled", recordConsole("Runtime.consoleAPICalled"));
  on("Log.entryAdded", recordConsole("Log.entryAdded"));
  await Promise.allSettled([
    send("Runtime.enable").catch(() => undefined),
    send("Log.enable").catch(() => undefined),
  ]);

  return {
    port,
    target,
    ws,
    send,
    evaluate,
    on,
    consoleTail: (limit = 50) => consoleRing.tail(limit),
    clearConsole: () => consoleRing.clear(),
    close: () => {
      if (closed) return;
      closed = true;
      failAll("CDP socket closed");
      ws.close();
    },
  };
}

/** Read the port the app is actually listening on, for diagnostics. */
export function resolvePort(port?: number): number {
  return port ?? Number(process.env.BASALT_CDP_PORT ?? DEFAULT_PORT);
}

/** Attach to the app's page target (the normal session path). */
export async function connect(options: ConnectOptions = {}): Promise<Cdp> {
  const port =
    options.port ?? Number(process.env.BASALT_CDP_PORT ?? DEFAULT_PORT);
  const target = await resolveTarget({ ...options, port });
  return attachTarget(port, target);
}

/**
 * Open a page outside the app shell and attach to it. Scenarios that render a
 * dev-only harness page use this; the app's own page and workspace are left
 * untouched. The caller owns the returned session and closes the target.
 */
export async function openPage(port: number, url: string): Promise<Cdp> {
  const endpoint = `http://127.0.0.1:${port}`;
  let target: CdpTarget | null = null;

  // Chromium exposes `/json/new` over HTTP; current builds require PUT.
  try {
    const response = await fetch(
      `${endpoint}/json/new?${encodeURIComponent(url)}`,
      { method: "PUT" },
    );
    if (response.ok) {
      const raw = (await response.json()) as unknown;
      if (isUsableTarget(raw) && raw.type === "page") {
        const record = raw as Record<string, unknown>;
        target = {
          id: String(record.id ?? ""),
          type: raw.type,
          url: String(record.url ?? url),
          webSocketDebuggerUrl: raw.webSocketDebuggerUrl,
        };
      }
    }
  } catch {
    // Fall through to the browser target below.
  }

  if (!target) {
    const browser = await connect({ port, kind: "browser" });
    try {
      const created = await browser.send<{ targetId: string }>(
        "Target.createTarget",
        { url },
      );
      const deadline = Date.now() + 10_000;
      for (;;) {
        const list = await fetchJson<unknown[]>(
          `${endpoint}/json/list`,
          1_000,
        );
        const match = Array.isArray(list)
          ? list.find(
              (value) =>
                isUsableTarget(value) &&
                String((value as Record<string, unknown>).id ?? "") ===
                  created.targetId,
            )
          : undefined;
        if (match && isUsableTarget(match)) {
          target = {
            id: created.targetId,
            type: match.type,
            url: String(match.url ?? url),
            webSocketDebuggerUrl: match.webSocketDebuggerUrl,
          };
          break;
        }
        if (Date.now() > deadline) {
          throw new Error(
            `openPage: target ${created.targetId} did not appear`,
          );
        }
        await sleep(100);
      }
    } finally {
      browser.close();
    }
  }

  if (!target) throw new Error("openPage: no page target was created");
  return attachTarget(port, target);
}
