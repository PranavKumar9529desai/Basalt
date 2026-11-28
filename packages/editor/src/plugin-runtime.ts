/**
 * Declarative CM6 Extension Runtime (ADR-049 / Gap E1).
 *
 * Reconstructs real CM6 Extensions from JSON specs emitted by WASM plugins
 * via `editor::register-extension`.
 */
import type { Extension } from "@codemirror/state";
import { keymap, type EditorView } from "@codemirror/view";
import { defineBlockWidget } from "./block-widgets/registry";
import {
  normalizeBlockTag,
  rejectPluginExtension,
} from "./block-widgets/plugin-block-widget";
import { blockLanguageForTag } from "./syntax/block-language-data";
import {
  pluginNodeNameForTag,
  registerBlockLanguage,
} from "./syntax/block-languages";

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

const INVALID_BINDINGS = "bindings must be an array of {key, command} strings.";

/** Kind of a spec the compiler could not narrow (removed/unknown kinds). A
 *  guard rather than an unchecked cast: the payload is caller-supplied. */
function specKindOf(spec: unknown): string {
  if (typeof spec === "object" && spec !== null && "kind" in spec) {
    const kind = spec.kind;
    if (typeof kind === "string") return kind;
  }
  return "unknown";
}

/** The one bindings validator; `buildPluginExtensions` may be reached without
 *  `parsePluginExtension`, so both paths call this. */
function validateKeymapBindings(
  bindings: unknown,
): KeymapSpec["bindings"] | null {
  if (!Array.isArray(bindings)) {
    return rejectPluginExtension("keymap", INVALID_BINDINGS);
  }
  const valid: KeymapSpec["bindings"] = [];
  for (const raw of bindings) {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      return rejectPluginExtension("keymap", INVALID_BINDINGS);
    }
    const binding = raw as { key?: unknown; command?: unknown };
    if (typeof binding.key !== "string" || typeof binding.command !== "string") {
      return rejectPluginExtension("keymap", INVALID_BINDINGS);
    }
    valid.push({ key: binding.key, command: binding.command });
  }
  return valid;
}

/**
 * Reconstruct real CM6 extensions from a plugin extension bundle or list of specs.
 *
 * Callers can hand in object literals that never went through
 * `parsePluginExtension`, so every rejection here goes through the same
 * warn-and-drop path (one warning, no throw).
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
      case "keymap": {
        const bindings = validateKeymapBindings(spec.bindings);
        if (bindings !== null) {
          exts.push(
            keymapSpecToExtension({ kind: "keymap", bindings }, options),
          );
        }
        break;
      }
      case "block-widget": {
        // Callers can hand in object literals that skip `parsePluginExtension`,
        // so validate the runtime shape here too.
        if (typeof spec.tag !== "string" || !spec.tag.trim()) {
          rejectPluginExtension("block-widget", "tag must be a non-empty string.");
          break;
        }
        if (
          (spec.className !== undefined && typeof spec.className !== "string") ||
          (spec.template !== undefined && typeof spec.template !== "string")
        ) {
          rejectPluginExtension(
            "block-widget",
            "className and template must be strings when present.",
          );
          break;
        }
        // One registration reserves the tag, claims the typed node and
        // contributes the widget; every rejection warns and drops once.
        const registration = registerBlockLanguage({
          id: normalizeBlockTag(spec.tag),
          aliases: [spec.tag],
          nodeName: pluginNodeNameForTag(spec.tag),
          className: spec.className,
          template: spec.template,
        });
        if (registration !== null) exts.push(defineBlockWidget(registration.spec));
        break;
      }
      default: {
        rejectPluginExtension(
          specKindOf(spec),
          `unsupported kind; expected "keymap" or "block-widget".`,
        );
        break;
      }
    }
  }

  return exts;
}

function parseKeymap(parsed: Record<string, unknown>): KeymapSpec | null {
  const bindings = validateKeymapBindings(parsed.bindings);
  return bindings === null ? null : { kind: "keymap", bindings };
}

function parseBlockWidget(
  parsed: Record<string, unknown>,
): PluginBlockWidgetSpec | null {
  const tag = parsed.tag;
  if (typeof tag !== "string" || !tag.trim()) {
    return rejectPluginExtension(
      "block-widget",
      "tag must be a non-empty string.",
    );
  }
  const owner = blockLanguageForTag(normalizeBlockTag(tag));
  if (owner) {
    return rejectPluginExtension(
      "block-widget",
      `tag "${tag.trim()}" is reserved by the ${owner.id} block language.`,
    );
  }
  if (parsed.className !== undefined && typeof parsed.className !== "string") {
    return rejectPluginExtension(
      "block-widget",
      "className must be a string when present.",
    );
  }
  if (parsed.template !== undefined && typeof parsed.template !== "string") {
    return rejectPluginExtension(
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
    return rejectPluginExtension(specKind, "payload is not valid JSON.");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return rejectPluginExtension(specKind, "payload must be a JSON object.");
  }
  const payload = parsed as Record<string, unknown>;

  switch (specKind) {
    case "keymap":
      return parseKeymap(payload);
    case "block-widget":
      return parseBlockWidget(payload);
    default:
      return rejectPluginExtension(
        specKind,
        `unsupported kind; expected "keymap" or "block-widget".`,
      );
  }
}
