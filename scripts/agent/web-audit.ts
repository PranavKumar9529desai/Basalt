#!/usr/bin/env bun
/**
 * Shared static-site visual audit helper for `apps/web` and `apps/docs-web`.
 *
 * Serves a built static directory, drives headless Chromium through the one
 * CDP client (`cdp.ts`), applies each theme through the site's real theme hook,
 * checks console errors and horizontal overflow, captures screenshots, and
 * writes a contact sheet + JSON report.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { arg, flag } from "./args";
import { connect, type Cdp, type ConsoleEvent } from "./cdp";
import { findWorktreeRoot, getAvailablePort } from "./instance";
import { buildContactSheet, decodePng, encodePng } from "./png";
import { captureWindow, parseViewport, settleFrame } from "./screenshot";

export interface ViewportSpec {
  name: string;
  width: number;
  height: number;
  dpr?: number;
}

export const DEFAULT_VIEWPORTS: ViewportSpec[] = [
  { name: "desktop", width: 1440, height: 900, dpr: 1 },
  { name: "mobile", width: 390, height: 844, dpr: 1 },
];

export interface SiteAuditDefinition {
  id: "web" | "docs";
  root: string;
  routes: string[];
  themes: string[];
}

export function siteAuditDefinition(
  site: "web" | "docs",
  worktree: string = findWorktreeRoot(),
): SiteAuditDefinition {
  if (site === "docs") {
    return {
      id: "docs",
      root: path.join(worktree, "apps", "docs-web", "dist"),
      routes: ["/docs/intro"],
      themes: ["amoled", "paper"],
    };
  }
  return {
    id: "web",
    root: path.join(worktree, "apps", "web", "dist"),
    routes: ["/"],
    themes: ["dark", "light"],
  };
}

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".wasm": "application/wasm",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
  ".xml": "application/xml",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};

export interface StaticServer {
  root: string;
  url: string;
  port: number;
  close(): Promise<void>;
}

/** Resolve a request pathname inside a static root, rejecting traversal. */
export function resolveStaticPath(root: string, requestPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(requestPath.split("?")[0] ?? "/");
  } catch {
    return null;
  }
  const relative = decoded.replace(/^\/+/, "");
  const base = path.resolve(root);
  const candidate = path.resolve(base, relative);
  if (candidate !== base && !candidate.startsWith(base + path.sep)) return null;
  return candidate;
}

function firstExisting(candidates: string[]): string | null {
  for (const candidate of candidates) {
    try {
      const stat = fs.statSync(candidate);
      if (stat.isFile()) return candidate;
      if (stat.isDirectory()) {
        const index = path.join(candidate, "index.html");
        if (fs.existsSync(index)) return index;
      }
    } catch {
      // Try the next candidate.
    }
  }
  return null;
}

export async function startStaticServer(
  root: string,
  options: { port?: number } = {},
): Promise<StaticServer> {
  const base = path.resolve(root);
  if (!fs.existsSync(base)) {
    throw new Error(`static root missing: ${base} — build the site first`);
  }
  const server = http.createServer((request, response) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405, { "content-type": "text/plain" });
      response.end("method not allowed");
      return;
    }
    const requestUrl = request.url ?? "/";
    const pathname = requestUrl.split("?")[0] ?? "/";
    const resolved = resolveStaticPath(base, pathname);
    if (!resolved) {
      response.writeHead(400, { "content-type": "text/plain" });
      response.end("bad path");
      return;
    }
    const candidates = [resolved];
    if (pathname.endsWith("/")) candidates.push(path.join(resolved, "index.html"));
    else candidates.push(`${resolved}.html`, path.join(resolved, "index.html"));
    let file = firstExisting(candidates);
    let status = 200;
    if (!file) {
      status = 404;
      file = path.join(base, "404.html");
      if (!fs.existsSync(file)) {
        response.writeHead(404, { "content-type": "text/plain" });
        response.end("not found");
        return;
      }
    }
    const content = fs.readFileSync(file);
    response.writeHead(status, {
      "content-type": MIME_TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream",
      "content-length": content.byteLength,
      "cache-control": "no-store",
    });
    if (request.method === "HEAD") response.end();
    else response.end(content);
  });
  const port = options.port ?? 0;
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    server.close();
    throw new Error("startStaticServer: unable to read server address");
  }
  return {
    root: base,
    url: `http://127.0.0.1:${address.port}`,
    port: address.port,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
}

function executableOnPath(name: string): string | null {
  try {
    const out = spawnSync("which", [name], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    if (out.status === 0) {
      const found = out.stdout.trim().split("\n")[0];
      if (found) return found;
    }
  } catch {
    // Ignore missing `which`.
  }
  return null;
}

/** Find a headless-capable Chromium binary on this machine. */
export function findChromiumExecutable(): string | null {
  const overrides = [process.env.BASALT_CHROMIUM, process.env.CHROME_BIN, process.env.CHROME_PATH];
  for (const override of overrides) {
    if (override && fs.existsSync(override)) return override;
  }
  for (const name of ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable", "chrome"]) {
    const found = executableOnPath(name);
    if (found) return found;
  }
  const homes = [process.env.HOME, os.homedir()].filter((value): value is string => Boolean(value));
  for (const home of new Set(homes)) {
    const playwrightRoot = path.join(home, ".cache", "ms-playwright");
    if (fs.existsSync(playwrightRoot)) {
      for (const entry of fs.readdirSync(playwrightRoot).sort().reverse()) {
        if (!entry.startsWith("chromium-")) continue;
        for (const relative of ["chrome-linux64/chrome", "chrome-linux/chrome"]) {
          const candidate = path.join(playwrightRoot, entry, relative);
          if (fs.existsSync(candidate)) return candidate;
        }
      }
    }
    const puppeteerRoot = path.join(home, ".cache", "puppeteer", "chrome");
    if (fs.existsSync(puppeteerRoot)) {
      for (const entry of fs.readdirSync(puppeteerRoot).sort().reverse()) {
        const candidate = path.join(puppeteerRoot, entry, "chrome-linux64", "chrome");
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  }
  return null;
}

export interface HeadlessChromium {
  cdp: Cdp;
  pid: number;
  executable: string;
  close(): Promise<void>;
}

function sleep(ms: number): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
}

/** Launch headless Chromium on a free CDP port and attach through `cdp.ts`. */
export async function launchHeadlessChromium(options: {
  executable?: string;
  width?: number;
  height?: number;
} = {}): Promise<HeadlessChromium> {
  const executable = options.executable ?? findChromiumExecutable();
  if (!executable) {
    throw new Error(
      "no Chromium executable found — set BASALT_CHROMIUM or install chromium/google-chrome",
    );
  }
  const port = await getAvailablePort();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "basalt-web-audit-"));
  const width = options.width ?? 1440;
  const height = options.height ?? 900;
  const child = spawn(
    executable,
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--hide-scrollbars",
      "--force-device-scale-factor=1",
      "--no-first-run",
      "--no-default-browser-check",
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      `--window-size=${width},${height}`,
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  try {
    const cdp = await connect({ port, waitMs: 15_000, urlIncludes: "" });
    return {
      cdp,
      pid: child.pid ?? 0,
      executable,
      close: async () => {
        try {
          cdp.close();
        } catch {
          // Socket may already be closed.
        }
        try {
          child.kill("SIGTERM");
        } catch {
          // Process already gone.
        }
        const exited = await Promise.race([
          new Promise<boolean>((resolve) => child.once("exit", () => resolve(true))),
          sleep(1_500).then(() => false),
        ]);
        if (!exited) {
          try {
            child.kill("SIGKILL");
          } catch {
            // Process already gone.
          }
        }
        fs.rmSync(userDataDir, { recursive: true, force: true });
      },
    };
  } catch (error) {
    try {
      child.kill("SIGKILL");
    } catch {
      // Ignore.
    }
    fs.rmSync(userDataDir, { recursive: true, force: true });
    throw error;
  }
}

async function navigateAndWait(cdp: Cdp, url: string, timeoutMs = 15_000): Promise<void> {
  const loaded = Promise.withResolvers<void>();
  const timer = setTimeout(() => {
    loaded.resolve();
  }, timeoutMs);
  const unsubscribe = cdp.on("Page.loadEventFired", () => loaded.resolve());
  try {
    await cdp.send("Page.enable");
    await cdp.send("Page.navigate", { url });
    await loaded.promise;
  } finally {
    clearTimeout(timer);
    unsubscribe();
  }
}

async function applyTheme(cdp: Cdp, site: "web" | "docs", theme: string): Promise<boolean> {
  const expression = `(() => {
    const id = ${JSON.stringify(theme)};
    const site = ${JSON.stringify(site)};
    if (site === "docs") {
      if (typeof window.__basaltDocsTheme === "function") {
        window.__basaltDocsTheme(id);
      } else {
        const option = document.querySelector('[data-theme-option="' + id + '"]');
        if (option) option.click();
      }
    } else {
      const swatch = document.querySelector('[data-live-theme="' + id + '"]');
      if (swatch) swatch.click();
    }
    return document.documentElement.dataset.theme === id;
  })()`;
  await cdp.evaluate<boolean>(expression, { timeoutMs: 4_000 });
  await settleFrame(cdp);
  return cdp.evaluate<boolean>(
    `document.documentElement.dataset.theme === ${JSON.stringify(theme)}`,
  );
}

export interface OverflowAudit {
  innerWidth: number;
  scrollWidth: number;
  overflowPx: number;
  offenders: Array<{
    tag: string;
    id: string;
    className: string;
    left: number;
    right: number;
    width: number;
  }>;
  truncated: boolean;
}

const OVERFLOW_EXPRESSION = `(() => {
  const innerWidth = window.innerWidth;
  const doc = document.documentElement;
  const scrollWidth = Math.max(doc.scrollWidth, document.body ? document.body.scrollWidth : 0);
  const offenders = [];
  for (const el of document.querySelectorAll("body *")) {
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") continue;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    if (rect.right <= innerWidth + 1 && rect.left >= -1) continue;
    let clipped = false;
    for (let parent = el.parentElement; parent; parent = parent.parentElement) {
      const parentStyle = getComputedStyle(parent);
      if (["hidden", "clip", "auto", "scroll"].includes(parentStyle.overflowX)) {
        clipped = true;
        break;
      }
    }
    if (clipped) continue;
    offenders.push({
      tag: el.tagName.toLowerCase(),
      id: el.id || "",
      className: typeof el.className === "string" ? el.className : "",
      left: Math.round(rect.left),
      right: Math.round(rect.right),
      width: Math.round(rect.width),
    });
  }
  return JSON.stringify({
    innerWidth,
    scrollWidth,
    overflowPx: Math.max(0, scrollWidth - innerWidth),
    offenders: offenders.slice(0, 20),
    truncated: offenders.length > 20,
  });
})()`;

export async function auditOverflow(cdp: Cdp): Promise<OverflowAudit> {
  const json = await cdp.evaluate<string>(OVERFLOW_EXPRESSION);
  return JSON.parse(json) as OverflowAudit;
}

export interface AuditShot {
  route: string;
  viewport: ViewportSpec;
  theme: string;
  path: string;
  relativePath: string;
  bytes: number;
  width: number;
  height: number;
  sha256: string;
  themeApplied: boolean;
  overflow: OverflowAudit;
  console: ConsoleEvent[];
  issues: string[];
}

export interface SiteAuditReport {
  site: "web" | "docs";
  root: string;
  url: string;
  outDir: string;
  contactSheet: string;
  reportPath: string;
  totalIssues: number;
  issues: string[];
  shots: AuditShot[];
}

export interface AuditStaticSiteOptions {
  site: "web" | "docs";
  root: string;
  outDir: string;
  routes?: string[];
  themes?: string[];
  viewports?: ViewportSpec[];
  chromium?: string;
}

function slugify(value: string): string {
  const slug = value
    .replace(/^\/+/, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "index";
}

function isConsoleError(event: ConsoleEvent): boolean {
  if (event.kind === "exception" || event.kind === "console-error") return true;
  return event.kind === "log" && event.level === "error";
}

/** Run the shared static-site audit for one built site. */
export async function auditStaticSite(
  options: AuditStaticSiteOptions,
): Promise<SiteAuditReport> {
  const routes = options.routes ?? (options.site === "docs" ? ["/docs/intro"] : ["/"]);
  const themes = options.themes ?? (options.site === "docs" ? ["amoled", "paper"] : ["dark", "light"]);
  const viewports = options.viewports ?? DEFAULT_VIEWPORTS;
  const outDir = path.resolve(options.outDir);
  fs.mkdirSync(outDir, { recursive: true });
  const server = await startStaticServer(options.root);
  const baseUrl = server.url;
  const browser = await launchHeadlessChromium({
    executable: options.chromium,
    width: viewports[0]?.width ?? 1440,
    height: viewports[0]?.height ?? 900,
  });
  const shots: AuditShot[] = [];
  try {
    for (const viewport of viewports) {
      await browser.cdp.send("Emulation.setDeviceMetricsOverride", {
        width: viewport.width,
        height: viewport.height,
        deviceScaleFactor: viewport.dpr ?? 1,
        mobile: false,
        screenWidth: viewport.width,
        screenHeight: viewport.height,
      });
      for (const route of routes) {
        const url = `${server.url}${route.startsWith("/") ? route : `/${route}`}`;
        browser.cdp.clearConsole();
        await navigateAndWait(browser.cdp, url);
        await settleFrame(browser.cdp);
        for (let themeIndex = 0; themeIndex < themes.length; themeIndex += 1) {
          const theme = themes[themeIndex]!;
          if (themeIndex > 0) browser.cdp.clearConsole();
          const themeApplied = await applyTheme(browser.cdp, options.site, theme);
          const consoleEvents = browser.cdp.consoleTail(200);
          const overflow = await auditOverflow(browser.cdp);
          const filename = `${options.site}-${viewport.name}-${slugify(route)}-${theme}.png`;
          const shotPath = path.join(outDir, filename);
          const result = await captureWindow(browser.cdp, shotPath, 1);
          const issues: string[] = [];
          if (!themeApplied) {
            issues.push(`theme "${theme}" was not applied (html[data-theme] mismatch)`);
          }
          const consoleErrors = consoleEvents.filter(isConsoleError);
          for (const event of consoleErrors) {
            issues.push(`${event.kind}${event.level ? `(${event.level})` : ""}: ${event.text}`);
          }
          if (overflow.overflowPx > 1) {
            issues.push(
              `horizontal overflow ${overflow.overflowPx}px (scrollWidth ${overflow.scrollWidth} > ${overflow.innerWidth})`,
            );
          }
          if (overflow.offenders.length > 0) {
            const first = overflow.offenders[0]!;
            issues.push(
              `${overflow.offenders.length} element(s) exceed viewport, first: <${first.tag}${first.id ? `#${first.id}` : ""}> right=${first.right}`,
            );
          }
          shots.push({
            route,
            viewport,
            theme,
            path: result.path,
            relativePath: path.relative(outDir, result.path),
            bytes: result.bytes,
            width: result.width,
            height: result.height,
            sha256: result.sha256,
            themeApplied,
            overflow,
            console: consoleEvents,
            issues,
          });
        }
      }
    }
  } finally {
    await browser.close();
    await server.close();
  }

  const images = shots.map((shot) => decodePng(fs.readFileSync(shot.path)));
  const sheet = buildContactSheet(images, {
    columns: Math.min(3, Math.max(1, shots.length)),
    cellWidth: 520,
  });
  const contactSheet = path.join(outDir, "contact-sheet.png");
  fs.writeFileSync(contactSheet, encodePng(sheet.width, sheet.height, sheet.rgba));
  const reportPath = path.join(outDir, "report.json");
  const allIssues = shots.flatMap((shot) =>
    shot.issues.map((issue) => `${shot.viewport.name} ${shot.route} ${shot.theme}: ${issue}`),
  );
  const report: SiteAuditReport = {
    site: options.site,
    root: path.resolve(options.root),
    url: baseUrl,
    outDir,
    contactSheet,
    reportPath,
    totalIssues: allIssues.length,
    issues: allIssues,
    shots,
  };
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  return report;
}

export function parseViewportSpecs(value: string): ViewportSpec[] {
  return value
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part, index) => {
      const [nameAndSize, dprText] = part.split("@");
      const colon = nameAndSize!.indexOf(":");
      const name = colon >= 0 ? nameAndSize!.slice(0, colon) : `vp${index + 1}`;
      const size = colon >= 0 ? nameAndSize!.slice(colon + 1) : nameAndSize!;
      const { width, height } = parseViewport(size);
      const dpr = dprText !== undefined ? Number(dprText) : 1;
      if (!Number.isFinite(dpr) || dpr <= 0) {
        throw new Error(`invalid viewport DPR in "${part}"`);
      }
      return { name, width, height, dpr };
    });
}

async function cli(): Promise<number> {
  const json = flag("json");
  const siteArg = arg("site", "web");
  if (siteArg !== "web" && siteArg !== "docs") {
    const message = `web-audit: --site must be web or docs (got "${siteArg}")`;
    console.error(message);
    if (json) process.stdout.write(`${JSON.stringify({ ok: false, error: message })}\n`);
    return 1;
  }
  const worktree = findWorktreeRoot();
  const definition = siteAuditDefinition(siteArg, worktree);
  const root = arg("root") ? path.resolve(arg("root")!) : definition.root;
  const outDir = path.resolve(arg("out") ?? path.join(worktree, ".basalt", "audits", siteArg));
  let viewports = DEFAULT_VIEWPORTS;
  if (arg("viewports")) {
    try {
      viewports = parseViewportSpecs(arg("viewports")!);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`web-audit: ${message}`);
      if (json) process.stdout.write(`${JSON.stringify({ ok: false, error: message })}\n`);
      return 1;
    }
  }
  const routes = arg("routes")
    ? arg("routes")!.split(",").map((route) => route.trim()).filter(Boolean)
    : definition.routes;
  const themes = arg("themes")
    ? arg("themes")!.split(",").map((theme) => theme.trim()).filter(Boolean)
    : definition.themes;
  const report = await auditStaticSite({
    site: siteArg,
    root,
    outDir,
    routes,
    themes,
    viewports,
    chromium: arg("chromium"),
  });
  if (json) {
    process.stdout.write(`${JSON.stringify(report)}\n`);
  } else {
    console.log(
      `web-audit ${report.site}: ${report.shots.length} shots, ${report.totalIssues} issue(s)`,
    );
    console.log(`contact sheet ${report.contactSheet}`);
    console.log(`report        ${report.reportPath}`);
    for (const issue of report.issues) console.log(`  - ${issue}`);
  }
  return report.totalIssues === 0 ? 0 : 1;
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const code = await cli().catch((error: unknown) => {
    console.error(`web-audit: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  });
  process.exit(code);
}
