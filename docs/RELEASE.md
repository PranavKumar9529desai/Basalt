# Basalt — Release & CI Process (READ BEFORE RELEASING OR EDITING WORKFLOWS)

> Why this file exists: the release pipeline decisions below are load-bearing and
> easy for an agent to "simplify" into something that burns GitHub Actions free
> tier or breaks an OS build. An agent doing release/CI work MUST read this file
> first. Agents experimenting with builds locally should read the **Cost model**
> section to understand why the workflow triggers look the way they do.

---

## 1. Workflow map (the only two workflows)

| File                            | Triggers                                     | Jobs                                                                                                                                                                            | Purpose                                                 |
| ------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `.github/workflows/ci.yml`      | push to `main`, every PR                     | `frontend` (oxlint → `tsc --noEmit` → vite build → vitest), `rust` (clippy `-D warnings` → `cargo test --workspace`), `build` (`ubuntu-22.04` + `windows-latest` Tauri bundles) | Quality gate + per-push package check **without macOS** |
| `.github/workflows/release.yml` | **tags `v*`** + `workflow_dispatch` (manual) | `build-and-release` matrix: `ubuntu-22.04`, `windows-latest`, **`macos-latest` (aarch64)**                                                                                      | Create draft GitHub Release with all 3 OS bundles       |

**Hard rule: macOS builds only ever happen on tags or manual dispatch.** Never
add `macos` to `ci.yml`'s matrix or any per-push trigger. See Cost model.

### Dependency between jobs

- `ci.yml`'s `build` job has `needs: [frontend, rust]` — a failing lint/type/
  test/clippy check cancels BOTH packaging jobs before they start. This is
  deliberate: Windows minutes (×2 multiplier) must never be spent on code that
  fails a free Linux check. A new quality check added to `ci.yml` automatically
  gates the `build` job only if `build` `needs:` it — keep that list in sync.
- `release.yml` intentionally does NOT run lint/type/test/clippy itself — the
  code being tagged already passed them on `main` before the tag was cut.
  In practice tags are cut from green `main`.

---

## 2. Cost model (why the triggers are shaped this way)

GitHub Free (private repo) — current official limits:

- **2,000 Actions minutes/month**, billed per-OS: **Windows ×2**, **macOS ×10**
- Artifacts: 500 MB (auto-delete after 90 days); cache: 10 GB/repo
- Concurrency: 20 jobs total, max 5 concurrent macOS jobs; job runtime cap 6 h
- **Public repos: unlimited minutes**

Effective monthly budgets (≈5–15 min per full Tauri build, less with caching):

| OS      | Effective budget | ≈ builds/month                         |
| ------- | ---------------- | -------------------------------------- |
| Linux   | 2,000 min        | 130–300+                               |
| Windows | 1,000 min (÷2)   | 65–150                                 |
| macOS   | 200 min (÷10)    | **~15–30 — scarce, treat as precious** |

Consequences:

- macOS job runs ~1 build per 1–2 days max if used daily; budget for
  ~2–4 tag releases/month comfortably.
- Under no circumstances add macOS to PR/push workflows.
- `ubuntu-24.04` (required for GTK4 >= 4.14 under CEF) matches `release.yml` —
  keep the two files' Linux image consistent so per-push builds predict release
  builds.

---

## 3. Release checklist (follow exactly)

1. **Bump version in ALL THREE places** — must stay in sync (currently `0.4.0`):
   - `apps/tauri/src-tauri/tauri.conf.json` → `"version"`
   - `apps/tauri/src-tauri/Cargo.toml` → `version`
   - `apps/tauri/package.json` → `"version"`
2. **Regenerate and verify release assets (WASM & icons)**:
   - Run `bun run build:wasm` to rebuild `graph_sim.wasm` and `frontmatter.wasm`.
   - Run `bun run verify:wasm` to verify graph physics and parser calculations.
   - **Commit any updated `.wasm` files and lockfiles**: CI does NOT build WASM. The release runner packages whatever `.wasm` binaries are committed into git. Releasing without this step will silently ship stale compute engines despite a green CI build.
   - Verify app icons under `apps/tauri/src-tauri/icons/` match current branding.
3. Ensure `main` is pushed and CI `build` job (Linux+Windows) is green on the
   tip commit.
4. Cut the tag: `git tag vX.Y.Z && git push origin vX.Y.Z`.
5. `release.yml` builds all 3 OS, uploads bundles to a **draft** release
   (`releaseDraft: true`). Review and publish the draft.
6. If anything fails on one OS, fix → commit → push → **re-tag at the new
   commit** (tags point at a commit; the release workflow runs per tag push).

### Local Linux bundle build & upload (zero CI credits)

If GitHub Actions compute credits are limited or you only need to refresh Linux binaries (`.deb`, `.AppImage`, `.rpm`) without triggering a paid-OS CI matrix:

1. Build release bundles locally on Linux:
   ```bash
   bun run --cwd apps/tauri tauri build
   ```
2. Upload and overwrite the Linux binaries on the target release via `gh`:
   ```bash
   gh release upload vX.Y.Z \
     apps/tauri/src-tauri/target/release/bundle/deb/*.deb \
     apps/tauri/src-tauri/target/release/bundle/appimage/*.AppImage \
     apps/tauri/src-tauri/target/release/bundle/rpm/*.rpm \
     --clobber
   ```
   _(Note: macOS `.dmg` and Windows `.msi` cannot be cross-compiled locally on Linux and require native OS toolchains or the `release.yml` GitHub Actions runner)._

---

## 4. Deliberate decisions / known gaps (DO NOT "fix" without asking)

- **No Intel macOS build** (`x86_64-apple-darwin`). Only Apple Silicon
  (aarch64). Intel would double macOS minutes (another ×10 runner). Revisit
  only if a user reports needing Intel.
- **Unsigned builds.** No code signing / notarization configured. macOS
  Gatekeeper will warn on first launch; Windows SmartScreen too. Signing needs
  certs + secrets; add deliberately, not as an afterthought.
- **Windows `.msi` only builds on Windows** (WiX is Windows-only). Cross-
  compiling Windows from Linux (`cargo-xwin`) is officially documented but
  "last resort" and produces NSIS only — the CI Windows runner is the correct
  Windows path, so no cargo-xwin anything in this repo.
- **WebView2 install mode**: default `downloadBootstrapper` on Windows.
  Increase to `embedBootstrapper`/`offlineInstaller` only if distribution
  needs offline/Windows 7 support.
- `tauri-action` is pinned **`@v1`** in BOTH workflows. Keep them the same
  major version.
- `releaseDraft: true` — releases are draft until manually published. Do not
  auto-publish; a broken auto-published release is worse than a delayed one.

---

## 5. Gotchas learned the hard way (keep these patterns intact)

- **Worker/asset URL bugs are the #1 build breaker.** Any `new Worker(new
URL(...))` or wasm import path must resolve from the file that contains it
  (relative to `import.meta.url`), not from where the file "should" be. Example:
  `features/graph/hooks/use-graph-engine/hook.ts` must reference
  `../lib/graphWorker.ts` (file lives in `lib/`, moved there by ADR-031).
  The `ci.yml` frontend build catches these on free Linux runners BEFORE the
  paid-OS matrix runs — don't delete that step.
- **Stale checked-in release assets (WASM / icon trap).** The GitHub Actions
  release workflow (`release.yml`) builds frontend and native Tauri bundles,
  but it does **not** compile WASM binaries from source on the runner. The app
  embeds checked-in `.wasm` files from git at build time. If Rust crates
  (`basalt-types`, `basalt-graph`, `basalt-parser`) or dependencies change and
  `bun run build:wasm` is not run locally and committed before cutting the tag,
  the release artifacts will ship with stale compute binaries despite a green CI
  build. Always run `bun run build:wasm && bun run verify:wasm` prior to cutting
  any release tag.
- **Runner disk exhaustion (`os error 28: No space left on device`).** Building
  large native workspaces with CEF, Wasmtime, and debug archives (`libtauri_lib.a`
  reaches >1GB) easily exhausts the default GitHub Actions runner storage (~14GB free).
  Always execute a "Free disk space" step (`rm -rf /usr/share/dotnet /usr/local/lib/android /opt/ghc /opt/hostedtoolcache/CodeQL`)
  before cargo compilation on Linux runners.
- **CEF Linux GTK requirement (`gtk4 >= 4.14`).** `tauri-runtime-cef` and `tauri-winit-gtk4`
  bind against GTK4 features requiring version `4.14+`. `ubuntu-22.04` ships GTK `4.6.9` and
  fails `pkg-config --libs --cflags gtk4 'gtk4 >= 4.14'`. Both `ci.yml` and `release.yml` MUST
  use `ubuntu-24.04` (which provides GTK 4.14.2). Never downgrade to `ubuntu-22.04`.
- **Linux packaging under CEF (`failed to run linuxdeploy`).** CEF bundles distributed
  on Linux contain pre-compiled Chromium shared libraries and resource packs that are incompatible
  with `linuxdeploy-plugin-appimage`'s glibc / desktop integration scanner on Ubuntu 24.04. Both
  workflows pass `args: "--bundles deb,rpm"` for Linux to package `.deb` and `.rpm` installers
  cleanly, bypassing the broken AppImage step while providing native Linux package managers.
- **Wall-clock performance assertions in CI tests.** Never assert tight real-time durations
  (e.g., `< 20ms` for 25k items) in unit tests without a generous ceiling (e.g., `< 100ms`).
  GitHub Actions runners share physical CPU threads and experience random scheduler throttles,
  which causes artificial test failures.
- **Agent troubleshooting guide on CI failure:**
  1. Inspect the failed job log via `gh run view <run-id> --log-failed` or `gh api repos/<owner>/<repo>/actions/jobs/<job-id>/logs`.
  2. If the error is `No space left on device`: verify the disk space cleanup step ran before cargo.
  3. If the error is `Requested 'gtk4 >= 4.14' but version of GTK is 4.6.9`: check that the runner image is `ubuntu-24.04`.
  4. If a test assertion fails on timing: check if a benchmark test has an overly strict millisecond threshold.
  5. Never trigger a `v*` release tag before `main` CI completes both Linux and Windows packaging passes cleanly.
- No `Co-Authored-By` or any auto-generated trailer in commit messages (hard
  user rule).

---

## 6. Where this file sits

- Loaded explicitly for release/CI work. `docs/CURRENT_WORK.md` links it from
  the session-start handoff; keep that link if you edit either file.
- If the GitHub Free tier numbers change (they have before), update §2 from the
  official docs: `docs.github.com/en/actions/reference/limits`.
