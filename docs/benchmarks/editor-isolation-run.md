# Canonical `editor-isolation` run

One command generates a deterministic 25k fixture vault, builds the packaged
bench binary, runs the `editor-isolation` surface, observes its report at the
path derived from the application's own report directory, and archives the
report with the vault manifest. Harness timing, sampling, phase definitions and
assertion logic are unchanged; no archived number is edited.

```bash
bun run bench:editor-isolation -- \
  --out docs/benchmarks/<YYYY-MM-DD>-editor-isolation
```

The implementation is [`scripts/bench/run-editor-isolation.ts`](../../scripts/bench/run-editor-isolation.ts).

## What the command does

1. Checks `BASALT_REPORTS_DIR` against the application's report directory and
   fails **before** the build or launch if they disagree.
2. Runs `bun run build:bench` (packaged `VITE_BENCH=1` binary at
   `apps/desktop/dist-packages/linux-unpacked/desktop`). Pass `--skip-build`
   with `--binary <path>` only when reusing an already verified binary.
3. Generates 25,000 fixture notes into a short temporary directory under
   `TMPDIR` and hashes their ordered names and bytes into `vault-manifest.json`.
4. Runs the surface through `scripts/bench/memory-attribution.ts` with
   `--report-file bench-editor-isolation.md`. The app writes that file through
   `write_dev_report` to `<TMPDIR>/basalt-reports`; `editor-isolation` never
   writes `benchmarks-summary.md`, so watching the default file caused a
   900 s watchdog timeout after the report had already landed.
5. Reads the report only when its mtime is newer than before the run, then
   copies the verbatim bytes into `--out`.

## Report path and overrides

`write_dev_report` resolves to `<std::env::temp_dir()>/basalt-reports`, and on
Unix `std::env::temp_dir()` reads `TMPDIR` (falling back to `/tmp`). The runner
and harness both derive the watched path from that directory. The app ignores
`BASALT_REPORTS_DIR`, so an override pointing anywhere else fails fast with an
actionable message instead of waiting on a watchdog that cannot fire. Keep
`TMPDIR` short: a repo-local path under the worktree can exceed Chromium's
Unix-socket limit; `/tmp` or `/tmp/opencode/...` are safe.

## Archive layout

- `bench-editor-isolation.md` — the harness report, byte-for-byte.
- `vault-manifest.json` — note count, total bytes and a sha256 over ordered
  note name, byte length and bytes. Two runs into fresh directories with the
  same `--notes` produce byte-identical manifests; no timestamp or absolute
  path enters it.
- `run.json` — surface, label, watched report path, report/manifest hashes and
  the vault manifest.

An existing `--out` folder is refused unless `--force` is passed, so a new run
gets a new folder and previous evidence is never overwritten.
