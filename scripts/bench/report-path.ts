/**
 * Report-path derivation shared by the editor-isolation runner and the memory
 * attribution harness.
 *
 * The app writes developer reports through `write_dev_report`, which resolves
 * to `<std::env::temp_dir()>/basalt-reports` (crates/basalt-napi/src/commands/dev.rs).
 * On Unix Rust's temp_dir() reads TMPDIR and falls back to /tmp. Watching any
 * other directory — notably a `BASALT_REPORTS_DIR` override the app ignores —
 * turns a finished report into an apparent watchdog timeout.
 */
import { join, resolve } from "node:path";

export const REPORTS_DIR_NAME = "basalt-reports";
export const REPORTS_DIR_OVERRIDE = "BASALT_REPORTS_DIR";
export const ISOLATION_REPORT_FILE = "bench-editor-isolation.md";
export const DEFAULT_REPORT_FILE = "benchmarks-summary.md";

export type Env = Readonly<Record<string, string | undefined>>;

/** Match Rust `std::env::temp_dir()` on Unix: TMPDIR, otherwise /tmp. */
export function appTempRoot(env: Env = process.env): string {
  return env.TMPDIR && env.TMPDIR.length > 0 ? env.TMPDIR : "/tmp";
}

/** Directory the application actually writes developer reports into. */
export function appReportsDir(env: Env = process.env): string {
  return join(appTempRoot(env), REPORTS_DIR_NAME);
}

/** Full path of one report the application writes. */
export function watchedReportPath(fileName: string, env: Env = process.env): string {
  return join(appReportsDir(env), fileName);
}

/**
 * Derive the watched directory from the app and reject an override that points
 * elsewhere. Call before launching the app so a mismatch fails immediately
 * instead of waiting on a watchdog that can never fire.
 */
export function assertReportDirConsistent(env: Env = process.env): string {
  const derived = appReportsDir(env);
  const override = env[REPORTS_DIR_OVERRIDE];
  if (override && resolve(override) !== resolve(derived)) {
    throw new Error(
      `${REPORTS_DIR_OVERRIDE}=${override} disagrees with the application's report directory ${derived}. ` +
        `The app ignores ${REPORTS_DIR_OVERRIDE} and always writes to <TMPDIR>/${REPORTS_DIR_NAME}; ` +
        `unset the override or set it to ${derived}.`,
    );
  }
  return derived;
}
