/**
 * Scenario vocabulary: one assertion per `check`, one line per outcome.
 *
 * A passing scenario prints a single line — the whole point of running a
 * scenario instead of eight `agent:call` invocations is that the evidence the
 * checks consumed never enters the caller's context. A failing scenario prints
 * only the checks that failed, with expected and actual.
 */

export interface Check {
  label: string;
  pass: boolean;
  detail?: string;
}

const checks: Check[] = [];

/** Record one assertion. `pass: false` is the only thing that fails the run. */
export function check(label: string, pass: boolean, detail?: string): void {
  checks.push({ label, pass, detail: pass ? undefined : detail });
}

/** Record a value equality with the mismatch spelled out. */
export function equal<T>(label: string, actual: T, expected: T): void {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  check(label, pass, `expected ${describe(expected)}, got ${describe(actual)}`);
}

function describe(value: unknown): string {
  const text = JSON.stringify(value);
  return text === undefined ? String(value) : text;
}

export interface WaitOptions {
  timeoutMs?: number;
  intervalMs?: number;
}

/**
 * Poll `probe` until `until` holds. The condition is re-read from the app on
 * every attempt, never assumed — a focus field, for example, settles a frame or
 * two after the DOM reports it.
 */
export async function waitFor<T>(
  label: string,
  probe: () => Promise<T>,
  until: (value: T) => boolean,
  options: WaitOptions = {},
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? 2_000;
  const intervalMs = options.intervalMs ?? 16;
  const deadline = Date.now() + timeoutMs;
  let last: T;
  for (;;) {
    last = await probe();
    if (until(last)) return last;
    if (Date.now() >= deadline) {
      throw new Error(`${label}: condition not met within ${timeoutMs}ms (last: ${describe(last)})`);
    }
    const { promise, resolve } = Promise.withResolvers<void>();
    setTimeout(resolve, intervalMs);
    await promise;
  }
}

/** Print the outcome and return the exit code: 0 when every check passed. */
export function report(title: string, elapsedMs: number): number {
  const failed = checks.filter((entry) => !entry.pass);
  if (failed.length === 0) {
    console.log(`PASS ${title} — ${checks.length} checks, ${Math.round(elapsedMs)}ms`);
    return 0;
  }
  console.log(`FAIL ${title} — ${failed.length} of ${checks.length} checks failed`);
  for (const entry of failed) {
    console.log(`  ✗ ${entry.label}`);
    if (entry.detail) console.log(`      ${entry.detail}`);
  }
  return 1;
}
