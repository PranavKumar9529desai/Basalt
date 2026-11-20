/**
 * Plugin-extension runtime hand-off (ADR-049).
 *
 * The CodeMirror-facing builders (`parsePluginExtension` /
 * `buildPluginExtensions`) live in @workspace/editor, whose static graph
 * includes the CodeMirror vendor chunk — that graph must stay OFF the boot
 * critical path. The editor controller chunk (lazy) installs the runtime
 * when it evaluates; shared/useLeafServices reads it synchronously.
 *
 * By construction the ONLY caller of getPluginExtensions is EditorController
 * (grep-pinned), so a null runtime (no editor ever opened) can only be
 * observed by a caller that does not exist yet — returning [] is exact.
 */
export type { ExtensionSpec } from "@workspace/editor";

export type PluginRuntime = Pick<
  typeof import("@workspace/editor"),
  "parsePluginExtension" | "buildPluginExtensions"
>;

let runtime: PluginRuntime | null = null;

export function installPluginRuntime(next: PluginRuntime): void {
  runtime = next;
}

export function pluginRuntime(): PluginRuntime | null {
  return runtime;
}
