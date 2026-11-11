/**
 * Declarative CM6 Extension Runtime (ADR-048 / Gap E1).
 *
 * Reconstructs real CM6 Extensions from JSON specs emitted by WASM plugins
 * via `editor::register-extension`.
 */
import type { Extension } from "@codemirror/state";
import { keymap, type EditorView } from "@codemirror/view";
import { registerBlockWidget } from "./block-widgets/registry";
import { pluginBlockWidgetSpec } from "./block-widgets/plugin-block-widget";

export { pluginBlockWidgetSpec } from "./block-widgets/plugin-block-widget";

export interface KeymapSpec {
  kind: "keymap";
  bindings: Array<{
    key: string;
    command: string;
  }>;
}

export interface PluginBlockWidgetSpec {
  kind: "block-widget";
  /** Fence info token this widget claims, e.g. "x-name" (backtick fences only). */
  tag: string;
  /** Optional scoping class on the widget container. */
  className?: string;
  /** Optional sanitized HTML wrapper; `{{body}}` is replaced by the escaped body. */
  template?: string;
}

export type ExtensionSpec = KeymapSpec | PluginBlockWidgetSpec;

export interface PluginExtensionBundle {
  pluginId: string;
  extensions: ExtensionSpec[];
}

export interface PluginExtensionOptions {
  onCommand?: (commandId: string) => void;
}

/** Fence tokens owned by built-in renderers; a plugin may not shadow them. */
const RESERVED_BLOCK_TAGS = new Set(["dql", "tasks", "mermaid", "math", "html"]);

function rejectExtension(kind: string, reason: string): null {
  console.warn(`[plugin-runtime] Rejected ${kind} spec: ${reason}`);
  return null;
}

function keymapSpecToExtension(
  spec: KeymapSpec,
  options?: PluginExtensionOptions,
): Extension {
  return keymap.of(
    spec.bindings.map((b) => ({
      key: b.key,
      run: (_view: EditorView) => {
        if (options?.onCommand) {
          options.onCommand(b.command);
        }
        return true;
      },
      preventDefault: true,
    })),
  );
}

/**
 * Reconstruct real CM6 extensions from a plugin extension bundle or list of specs.
 */
export function buildPluginExtensions(
  bundleOrSpecs: PluginExtensionBundle | ExtensionSpec[],
  options?: PluginExtensionOptions,
): Extension[] {
  const specs = Array.isArray(bundleOrSpecs)
    ? bundleOrSpecs
    : bundleOrSpecs.extensions;

  const exts: Extension[] = [];

  for (const spec of specs) {
    switch (spec.kind) {
      case "keymap":
        exts.push(keymapSpecToExtension(spec, options));
        break;
      case "block-widget":
        if (typeof spec.tag !== "string" || !spec.tag.trim()) break;
        if (RESERVED_BLOCK_TAGS.has(spec.tag.trim().toLowerCase())) break;
        exts.push(
          registerBlockWidget(
            pluginBlockWidgetSpec({
              tag: spec.tag,
              className: spec.className,
              template: spec.template,
            }),
          ),
        );
        break;
      default:
        break;
    }
  }

  return exts;
}

function parseKeymap(parsed: Record<string, unknown>): KeymapSpec | null {
  if (!Array.isArray(parsed.bindings)) {
    return rejectExtension(
      "keymap",
      "bindings must be an array of {key, command} strings.",
    );
  }
  const bindings: KeymapSpec["bindings"] = [];
  for (const raw of parsed.bindings) {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      return rejectExtension(
        "keymap",
        "bindings must be an array of {key, command} strings.",
      );
    }
    const binding = raw as { key?: unknown; command?: unknown };
    if (typeof binding.key !== "string" || typeof binding.command !== "string") {
      return rejectExtension(
        "keymap",
        "bindings must be an array of {key, command} strings.",
      );
    }
    bindings.push({ key: binding.key, command: binding.command });
  }
  return { kind: "keymap", bindings };
}

function parseBlockWidget(
  parsed: Record<string, unknown>,
): PluginBlockWidgetSpec | null {
  const tag = parsed.tag;
  if (typeof tag !== "string" || !tag.trim()) {
    return rejectExtension("block-widget", "tag must be a non-empty string.");
  }
  if (RESERVED_BLOCK_TAGS.has(tag.trim().toLowerCase())) {
    return rejectExtension("block-widget", `tag "${tag.trim()}" is reserved.`);
  }
  if (parsed.className !== undefined && typeof parsed.className !== "string") {
    return rejectExtension(
      "block-widget",
      "className must be a string when present.",
    );
  }
  if (parsed.template !== undefined && typeof parsed.template !== "string") {
    return rejectExtension(
      "block-widget",
      "template must be a string when present.",
    );
  }
  return {
    kind: "block-widget",
    tag,
    className: parsed.className as string | undefined,
    template: parsed.template as string | undefined,
  };
}

/**
 * Parses raw JSON payload into typed ExtensionSpec.
 */
export function parsePluginExtension(
  specKind: string,
  jsonPayload: string,
): ExtensionSpec | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonPayload);
  } catch {
    return rejectExtension(specKind, "payload is not valid JSON.");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return rejectExtension(specKind, "payload must be a JSON object.");
  }
  const payload = parsed as Record<string, unknown>;

  switch (specKind) {
    case "keymap":
      return parseKeymap(payload);
    case "block-widget":
      return parseBlockWidget(payload);
    default:
      return rejectExtension(
        specKind,
        `unsupported kind; expected "keymap" or "block-widget".`,
      );
  }
}
