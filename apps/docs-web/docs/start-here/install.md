---
sidebar_position: 1
---

# Install Basalt

Basalt is a pre-1.0 desktop app for Linux, macOS and Windows. You can install
a prebuilt release or build and install from source.

## Prebuilt releases

Prebuilt assets for Linux (x86_64), macOS (arm64) and Windows (x86_64) are
attached to each [GitHub release](https://github.com/PranavKumar9529desai/Basalt/releases/latest).
They are produced by `.github/workflows/release.yml` when a `v*` tag is pushed
(or the workflow is dispatched), with electron-builder targets:

- Linux — AppImage
- macOS — DMG
- Windows — NSIS installer

The CI release artifacts are unsigned, and macOS notarization is deliberately
skipped, so expect your operating system to show its usual security prompt.

## From source (Linux local installer)

The one documented local build/install workflow is run from the repository
root on Linux:

```bash
bun run install:local
```

It calls `bun run release`, which runs the `check:release` gate chain first
(desktop typecheck, generated command IDs, asset formats, settings schema,
settings migration tests, frontmatter WASM verification and API surface check),
then builds the release Node-API addon, renderer and production host, and
packages the Linux unpacked tree and AppImage.

The installer discards any previously packaged tree, copies the freshly built
unpacked tree to `~/.local/lib/basalt/app`, writes a launcher at
`~/.local/bin/basalt`, installs icons under `~/.local/share/icons/hicolor`, and
writes a desktop entry at `~/.local/share/applications/basalt.desktop`. Make
sure `~/.local/bin` is on your `PATH` to launch `basalt` by name. The script
accepts only `--help`; there is no alternative installer flag or second local
install path.

### Prerequisites

- **Bun** — CI pins Bun 1.4.2.
- **Stable Rust toolchain** — builds the native addon and core.
- **C toolchain** — builds the Node-API addon.
- **Linux build packages** — fontconfig and freetype headers, plus `patchelf`
  when packaging the AppImage. CI's Ubuntu 24.04 job installs `pkg-config`,
  `build-essential`, `libssl-dev`, `libfontconfig1-dev`, `libfreetype-dev` and
  `patchelf`.

The full gate chain and artifact layout are documented in
[`docs/conventions/release-path.md`](https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/conventions/release-path.md).

## Development setup

```bash
bun install
bun run dev
```

`bun run dev` starts the Electron development harness. Use `bun run lint` and
`bun run --cwd apps/desktop typecheck` for checks; see the repository's
`AGENTS.md` for contributor rules.

Next: open your [first vault](./first-vault.md), or read
[compatibility and limits](./compatibility-and-limits.md) before migrating an
existing Obsidian vault.
