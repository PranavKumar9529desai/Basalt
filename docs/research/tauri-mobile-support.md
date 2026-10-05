# Tauri 2 Mobile Support for Basalt

**Date:** 2026-09-25  
**Scope:** Whether Basalt can use its existing Tauri 2 application for Android and iOS, what the vault/Rust/Wasm architecture needs, and whether Tauri remains the best strategic choice. This is a research note, not a build result or implementation plan.

**Reading rule:** “Repository fact” means the cited Basalt files establish it. “External claim” means a cited primary source establishes it. “Inference/recommendation” means the conclusion or next step follows from those facts and has not been measured in Basalt.

## Executive decision

**Tauri 2 is the best strategic candidate for Basalt mobile because it preserves the existing React + Rust + Wasm architecture, but it is not ready for an immediate store build.** First prove a mobile storage abstraction, native user-selected-vault access, plugin-host/dependency compatibility, and touch/lifecycle UI on real devices.

Tauri can technically build both Android and iOS apps: Tauri 2 has mobile development and distribution documentation, mobile entry points, native Swift/Kotlin plugin support, Android and iOS capabilities, and store workflows. That is framework support, not evidence that this repository currently compiles or ships on either platform.

## What is verified in this repository

### Existing Tauri and compute architecture

- The root `README.md` describes Basalt as a Tauri/Rust desktop Markdown workspace with a React frontend. `apps/tauri/package.json` has Tauri 2 JavaScript packages, while the app has Linux/macOS build scripts rather than Android/iOS scripts.
- `apps/tauri/src-tauri/tauri.conf.json` has desktop window configuration, identifier `com.basalt.desktop`, `csp: null`, an asset scope of `**`, and desktop bundle targets. `apps/tauri/src-tauri/capabilities/default.json` references `desktop-schema.json` and grants a desktop-oriented dialog set. The generated mobile projects are absent.
- `apps/tauri/src-tauri/src/lib.rs` already contains `#[cfg_attr(mobile, tauri::mobile_entry_point)]`. This is a useful Tauri 2 compatibility signal, but it does not prove the whole workspace, plugins, or native dependencies compile for either mobile target.
- The lockfile currently resolves the Tauri core to 2.11.5, the Rust dialog plugin to 2.7.3, the JavaScript API to 2.11.1, the CLI to 2.10.0, and the JavaScript dialog plugin to 2.6.0. These are the versions that should be pinned for a future spike rather than assuming current branches behave identically.
- The React UI and Rust command layer are reusable candidates: the frontend is a normal web application, the backend is Rust, and existing `basalt-wasm` bridges are intended to run in the webview/worker. A mobile build still needs a real compile and device run.

### Vault and filesystem assumptions

- `crates/basalt-vault/src/watcher.rs` recursively watches a `Path` with `notify::RecommendedWatcher` and emits absolute `PathBuf` values. `crates/basalt-vault/src/indexer.rs` uses `ignore::WalkBuilder`, filesystem metadata, Rayon, and direct file reads. Native commands also use `std::fs`, `std::fs::rename`, directory creation/removal, temporary files, and direct path validation.
- `open_vault_dialog` calls the Tauri dialog plugin's `blocking_pick_folder()`. The current dialog documentation says Android and iOS **do not support a folder picker**. This command is therefore a direct mobile blocker for the current “choose an existing vault folder” flow, not a cosmetic UI difference.
- `AppState` stores a vault path and watcher, while the cache and Tantivy index paths are derived from that path. A mobile URI/bookmark or app-managed vault cannot be represented safely by the current path-only assumptions without a storage design.
- `plugins/host` is a native Wasmtime component-model host with `cranelift`, on-disk cache, and WASI Preview 2 features. It is not part of the `basalt-wasm` webview bridge path. Mobile support of this dependency set, its filesystem ports, memory limits, caching, and lifecycle behavior have not been tested here.

## External evidence: Tauri can build and distribute mobile apps

- Tauri 2.0 became stable on 2 October 2024 and explicitly describes a frontend running in the OS WebView with a mostly Rust application core. The Tauri 2 release page is [tauri@2.11.5](https://v2.tauri.app/release/tauri/v2.11.5/) (1 July 2026), so the stable v2 line remains the relevant target for this note.
- Tauri documents `npm run tauri android dev` and `npm run tauri ios dev`, optional Android Studio/Xcode projects, and mobile development-server requirements. Android requires Android Studio, SDK/SDK Platform-Tools, NDK, build tools, command-line tools, and Rust Android targets. iOS requires Rust iOS targets, Homebrew, CocoaPods, and Xcode/macOS for the normal Apple workflow. See [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) and [Tauri development](https://v2.tauri.app/develop/).
- Tauri documents an Android AAB command (`npm run tauri android build -- --aab`), recommends AAB for Google Play, and documents APK builds for testing. Play distribution requires a Play Console account and code signing. Tauri’s minimum Android version is Android 7.0 / SDK 24; supported ABIs include aarch64, armv7, i686, and x86_64. See [Google Play distribution](https://v2.tauri.app/distribute/google-play/).
- iOS distribution requires Apple Developer enrollment, App Store Connect registration, code signing, and a macOS/Xcode build/archive flow. See [App Store distribution](https://v2.tauri.app/distribute/app-store/) and [iOS signing](https://v2.tauri.app/distribute/sign/ios/). Tauri supports the workflow but does not remove signing, review, or account obligations.

## Constraints and required adaptation

### 1. Filesystem and vault access are the largest product decision

Tauri's filesystem plugin lists Android and iOS support but restricts access to the application folder by default. It also requires platform-specific setup: Android external-storage permissions where applicable and an iOS `PrivacyInfo.xcprivacy` reason for the file-timestamp API. Its documented security model rejects path traversal, and its supported paths are not a substitute for an arbitrary external vault. See the [Tauri filesystem plugin](https://v2.tauri.app/plugin/file-system/).

The platform APIs explain why this is not a small `PathBuf` change:

- Android's Storage Access Framework can grant a user-selected directory tree with `ACTION_OPEN_DOCUMENT_TREE` and returns URI-based access. The grant is limited to the selected tree; it is not general filesystem access. Android 11 and later also restrict selection of the internal-storage root, SD-card roots, and `Download`. See [Android shared-storage/SAF documentation](https://developer.android.com/training/data-storage/shared/documents-files).
- iOS directory access outside the app container uses a document picker and security-scoped URL/bookmark. Access requires starting the security scope, coordinating file operations, stopping the scope, and handling revoked/stale access. See [Apple: Providing access to directories](https://developer.apple.com/documentation/uikit/providing-access-to-directories.md).
- Android app-specific files are private and are removed on uninstall; they are suitable for private cache/secrets but not a vault users expect to retain independently. See [Android app-specific storage](https://developer.android.com/training/data-storage/app-specific).

Tauri's [mobile dialog source](https://raw.githubusercontent.com/tauri-apps/plugins-workspace/v2/plugins/dialog/src/commands.rs) reinforces the blocker: its Rust command returns `FolderPickerNotImplemented` for a mobile directory request. The [Android](https://raw.githubusercontent.com/tauri-apps/plugins-workspace/v2/plugins/fs/src/android.rs) and [iOS](https://raw.githubusercontent.com/tauri-apps/plugins-workspace/v2/plugins/fs/src/ios.rs) fs-plugin sources do show support for Android `content://` file descriptors and iOS security-scoped `file://` URLs. **Inference:** those are file-open seams, not a complete portable vault-directory, rename, metadata, recursive-watch, or Tantivy-index abstraction. A custom Tauri mobile plugin using Android SAF and iOS document-picker/bookmark APIs is likely required for an external vault; a managed internal vault is a smaller but different product decision.

**Inference/recommendation:** Define a platform-neutral vault location (for example, a managed app vault or a persisted external handle) and make the Rust vault/index/search operations use it. Do not change the desktop path semantics ad hoc. Decide whether an external vault is edited in place, copied/imported, or synchronized, including the uninstall/revocation/offline cases.

### 2. WebView and Wasm reuse are promising, not proven

Tauri uses the system Chromium-based Android WebView and does not bundle it; the runtime therefore depends on the device's selected provider. On iOS it uses WKWebView/WebKit, so the OS/WebKit version controls available web APIs. See [Tauri webview versions](https://v2.tauri.app/reference/webview-versions/) and Apple's [WKWebView](https://developer.apple.com/documentation/webkit/wkwebview).

The existing `frontmatter-wasm` and `graph-wasm` bridges should be plausible in a modern mobile webview because they run in JavaScript/worker code, but Basalt has not tested WebAssembly, workers, memory pressure, CodeMirror, Excalidraw, React Flow, or WebGL2 on Android/iOS. A desktop browser test is not equivalent to the actual Tauri mobile webview.

The native Wasmtime plugin host is a separate risk. Its current feature set includes Cranelift compilation, on-disk caching, and WASI Preview 2. Mobile compilation and operation of those native dependencies, plus plugin host shutdown during suspend/backgrounding, are unresolved. The host should be feature-gated or deferred for an initial mobile slice if it prevents a safe editor/search build; claiming desktop plugin parity without a device proof would be misleading.

### 3. Desktop UI and lifecycle need a mobile pass

The current configuration is an 800×600 undecorated desktop window with desktop bundle settings. The shell and feature registry are built around a desktop workbench; multi-pane layouts, keyboard shortcuts, hover/context menus, drag/drop assumptions, and window behavior need touch-safe navigation, safe-area handling, and mobile back-button behavior. Tauri exposes mobile lifecycle events and native plugin hooks, but it does not make an Obsidian-class desktop workspace automatically usable on a phone.

A first mobile slice should measure cold open, editing latency, search/indexing, memory pressure, suspend/resume, and the effect of the Android back button. This is product work, not a Tauri configuration switch.

### 4. Security capabilities must be split by platform

Tauri capabilities can target `iOS` and `android` separately, and commands/plugin permissions are capability-gated. The current `default.json` uses the desktop schema. Mobile should receive a separately reviewed capability file rather than broadening the desktop permissions or copying desktop-only plugin permissions. See [Tauri capabilities](https://v2.tauri.app/security/capabilities/) and [mobile plugin development](https://v2.tauri.app/develop/plugins/develop-mobile/).

Tauri Stronghold supports Android and iOS for encrypted secrets/keys, but it is not a drop-in replacement for Basalt's Markdown vault, Tantivy index, plugin data, or cache. **Recommendation:** use it only for a defined secret store after a threat model and migration decision. Platform Keychain/Keystore facilities remain relevant alternatives for keys; see [Apple Keychain](https://developer.apple.com/documentation/security/keychain-services) and [Android Keystore](https://developer.android.com/privacy-and-security/keystore).

## Strategic alternatives (inference/recommendation)

| Option                           | Reuse for Basalt                                                       | Advantages                                                                                                   | Main drawback                                                                                                                                              |
| -------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Tauri 2**                      | Highest: React, Rust commands, Wasm, existing plugin concepts          | One webview/native architecture; native Rust and Swift/Kotlin extension points; preserves current investment | Must solve external-vault access, mobile lifecycle/UI, and native dependency compatibility                                                                 |
| Capacitor                        | Frontend can be reused, but Rust/Wasm architecture is not native to it | Mature web-first mobile runtime and Swift/Java plugin APIs                                                   | Adds a second container/runtime and requires a new native bridge for Basalt's Rust/Wasm value                                                              |
| Apache Cordova                   | Web UI reuse only                                                      | Established native-project/plugin model                                                                      | Duplicates the current Tauri investment and does not reuse the native Rust/Wasm host                                                                       |
| Separate native Android/iOS apps | Little beyond the product design                                       | Best platform integration and store fit                                                                      | Duplicates UI, domain, and compute architecture; highest maintenance cost                                                                                  |
| PWA/web companion                | High for a constrained web UI                                          | Lowest native distribution friction; no second native app container                                          | No dependable parity for Rust/Wasm, native directory access, background indexing, or current plugin host; installation behavior varies by browser/platform |

Capacitor describes itself as a native runtime for web apps with Swift/Java plugins, and Cordova provides supported Android/iOS native-project workflows. Those are real alternatives for a web-only companion, but neither is a simpler replacement for Basalt's Rust/Wasm architecture. See [Capacitor documentation](https://capacitorjs.com/docs/) and [Cordova Android platform guide](https://cordova.apache.org/docs/en/latest/guide/platforms/android/). PWA installation and browser support are also platform-dependent; see [MDN's installability guide](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable).

## Recommendation and validation sequence

1. **Run a narrow Tauri mobile spike** on the pinned Tauri 2/core/plugin versions: generate Android and iOS projects, compile the Rust workspace, and boot a minimal existing React screen. This is framework validation, not a release commitment.
2. **Choose the vault contract first:** managed app vault, user-selected external vault, or import/copy. Specify uninstall, offline, permission-revocation, backup, and migration behavior.
3. **Add a platform-neutral `VaultLocation`/storage boundary** and native mobile folder access where needed. Adapt recursive enumeration, reads/writes, renames, metadata/mtime, watcher behavior, cache/index paths, and plugin storage rather than passing raw paths across every layer.
4. **Split capabilities and security configuration** into desktop and mobile targets. Audit CSP/asset scope, external URL/opener access, plugin permissions, and native storage grants. Keep Stronghold/key material out of the Markdown vault unless a separate threat model says otherwise.
5. **Prove mobile WebView behavior** for Wasm workers, CodeMirror, Excalidraw, React Flow, WebGL2, memory pressure, suspend/resume, and Android back navigation on physical devices plus simulators.
6. **Gate the Wasmtime host:** test a plugin boot/shutdown and capability path on each target; if unsupported, ship a deliberately feature-gated mobile build rather than a fake parity claim.
7. **Treat store setup as a separate gate:** Android Play AAB/signing and iOS Apple Developer/Xcode/signing/review are required even after a local mobile build works.

## Uncertainty and open validation

- No Basalt Android or iOS compile, simulator run, physical-device run, store build, or submission was performed in this research.
- No external-vault test has been run through Android SAF or an iOS security-scoped bookmark; no permission-revocation or uninstall test has been run.
- The current Tauri dialog folder-picker limitation is a version-sensitive fact. Pin and re-check the exact Tauri/plugin versions used by the spike; do not assume a future plugin release will remove the need for a native abstraction.
- Tauri 3 alpha releases exist, but this note evaluates Tauri 2 because Basalt currently uses Tauri 2 APIs and packages. Do not mix a Tauri 3 spike into a Tauri 2 compatibility result.
- The minimum supported iOS version and the exact WebKit feature matrix for Basalt's dependencies were not established. Choose them from the tested feature set, not from the broad statement that a platform has a webview.
- Wasmtime's Android/iOS compilation, plugin-host memory/cache behavior, and behavior across mobile suspension/termination are unresolved. A successful desktop plugin test is not evidence for mobile.

## Linked primary sources

- [Tauri 2.0 stable release](https://v2.tauri.app/blog/tauri-20/) and [Tauri 2.11.5 release](https://v2.tauri.app/release/tauri/v2.11.5/)
- [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) and [mobile development](https://v2.tauri.app/develop/)
- [Tauri webview versions](https://v2.tauri.app/reference/webview-versions/)
- [Tauri filesystem plugin](https://v2.tauri.app/plugin/file-system/), [dialog plugin](https://v2.tauri.app/plugin/dialog/), and [capabilities](https://v2.tauri.app/security/capabilities/)
- [Tauri mobile plugin development](https://v2.tauri.app/develop/plugins/develop-mobile/)
- [Android SAF and shared storage](https://developer.android.com/training/data-storage/shared/documents-files), [app-specific storage](https://developer.android.com/training/data-storage/app-specific), and [Android Keystore](https://developer.android.com/privacy-and-security/keystore)
- [Apple directory access](https://developer.apple.com/documentation/uikit/providing-access-to-directories.md), [WKWebView](https://developer.apple.com/documentation/webkit/wkwebview), and [Keychain](https://developer.apple.com/documentation/security/keychain-services)
- [Google Play distribution](https://v2.tauri.app/distribute/google-play/) and [App Store/iOS distribution](https://v2.tauri.app/distribute/app-store/) / [iOS signing](https://v2.tauri.app/distribute/sign/ios/)
- [Tauri Stronghold](https://v2.tauri.app/plugin/stronghold/)
- [Capacitor documentation](https://capacitorjs.com/docs/) and [Apache Cordova Android guide](https://cordova.apache.org/docs/en/latest/guide/platforms/android/)
