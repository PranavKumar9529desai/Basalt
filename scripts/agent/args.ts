/**
 * argv helpers shared by the agent CLIs. `--flag value` pairs are consumed as
 * pairs, so `--timeout 5000` is never mistaken for a JSON positional.
 */

/** Flags that take a separate value argument. */
const VALUE_FLAGS: Record<string, true> = {
  port: true,
  timeout: true,
  note: true,
  instance: true,
  worktree: true,
  id: true,
  "source-vault": true,
  out: true,
  seconds: true,
  "max-width": true,
  tool: true,
  surface: true,
  scale: true,
  margin: true,
  clip: true,
  viewport: true,
  dpr: true,
  selector: true,
  strips: true,
  site: true,
  root: true,
  themes: true,
  viewports: true,
  routes: true,
  chromium: true,
};

/** Value of `--name <value>`, or `fallback` when the flag is absent or valueless. */
export function arg(name: string, fallback?: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  const value = process.argv[index + 1];
  return value && !value.startsWith("--") ? value : fallback;
}

export function flag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

/**
 * Positional args with `--flag value` pairs removed. Index 0 is the first word
 * after the script path, so `ctl.ts call app_state` yields `["call", "app_state"]`.
 */
export function positionals(): string[] {
  const out: string[] = [];
  for (let index = 2; index < process.argv.length; index += 1) {
    const value = process.argv[index];
    if (value === undefined) break;
    if (!value.startsWith("--")) {
      out.push(value);
      continue;
    }
    if (VALUE_FLAGS[value.slice(2)] === true) index += 1;
  }
  return out;
}
