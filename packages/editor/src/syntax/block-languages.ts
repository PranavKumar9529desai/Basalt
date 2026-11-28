/**
 * Block-language registration (ADR-026 single grammar, ADR-049 arbitration).
 *
 * One descriptor row owns a language's aliases, typed node and rendering
 * contribution. Built-in rows are static; plugin rows register at runtime
 * through `registerBlockLanguage`, which reserves every alias, makes the one
 * tagged-fence parser emit the typed node and contributes the widget that
 * claims it. `dispose()` (or `unregisterBlockLanguage`) removes all of them.
 *
 * Every derived surface — fence map, reserved-tag set, node declarations and
 * widget claims — is computed from these rows, so no consumer keeps its own
 * tag table. Built-in rows are checked first, so a plugin cannot shadow one.
 */
import type { AnyBlockWidgetSpec } from "../block-widgets/contract";
import { dqlBlockSpec } from "../block-widgets/dql-widget";
import { mermaidBlockSpec } from "../block-widgets/mermaid-widget";
import { taskQueryBlockSpec } from "../block-widgets/task-query-widget";
import {
  createPluginWidgetSpec,
  normalizeBlockTag,
  rejectPluginExtension,
} from "../block-widgets/plugin-block-widget";
import {
  BUILTIN_BLOCK_LANGUAGES,
  blockLanguageForTag as builtinBlockLanguageForTag,
  type BlockLanguageDescriptor,
} from "./block-language-data";

export type { BlockLanguageDescriptor } from "./block-language-data";
export { claimBlockLanguage } from "./block-language-data";

/** A descriptor with its widget contribution resolved. */
export interface BuiltinBlockLanguage extends BlockLanguageDescriptor {
  readonly spec: AnyBlockWidgetSpec;
}

/** Widget implementations keyed by the descriptor's contribution id. No fence
 *  tags live here: the descriptor is the only place that names aliases. */
const WIDGET_SPECS: Readonly<Record<string, AnyBlockWidgetSpec>> = {
  dql: dqlBlockSpec,
  tasks: taskQueryBlockSpec,
  mermaid: mermaidBlockSpec,
};

/** One row per built-in block language, in registration order. */
export function builtinBlockLanguages(): readonly BuiltinBlockLanguage[] {
  return BUILTIN_BLOCK_LANGUAGES.map((row) => ({
    ...row,
    spec: WIDGET_SPECS[row.widget.id],
  }));
}

/** Descriptor surface pinned by `tests/api/public-api.test.ts`. */
export function blockLanguageDescriptors(): readonly BlockLanguageDescriptor[] {
  return BUILTIN_BLOCK_LANGUAGES;
}

/** Declarative payload for one plugin block language. */
export interface PluginBlockLanguageConfig {
  /** Stable identity, also the owner named in a collision diagnostic. */
  readonly id: string;
  /** Every fence info tag owned by this language. */
  readonly aliases: readonly string[];
  /** Typed node the single tagged-fence parser emits for these aliases. */
  readonly nodeName: string;
  /** Optional scoping class on the widget container. */
  readonly className?: string;
  /** Optional sanitized HTML wrapper; `{{body}}` receives escaped source. */
  readonly template?: string;
}

/** The rendering contribution returned by one registration call. */
export interface BlockLanguageRegistration {
  readonly config: PluginBlockLanguageConfig;
  /** Widget spec claiming the typed node; install it with `defineBlockWidget`. */
  readonly spec: AnyBlockWidgetSpec;
  /** Remove the descriptor and every derived contribution. */
  dispose(): void;
}

const pluginLanguages = new Map<string, PluginBlockLanguageConfig>();
/** Refcount of registrations claiming a typed node: two tags may share one. */
const nodeNameRefs = new Map<string, number>();

/** Lezer node a declarative plugin block-widget claims for its fence tag. */
export function pluginNodeNameForTag(tag: string): string {
  const pascal = normalizeBlockTag(tag).replace(
    /(^|[^a-z0-9])([a-z0-9])/gi,
    (_match, _separator: string, letter: string) => letter.toUpperCase(),
  );
  return `Plugin${pascal}Block`;
}

function pluginOwnerForTag(tag: string): PluginBlockLanguageConfig | undefined {
  const key = normalizeBlockTag(tag);
  for (const config of pluginLanguages.values()) {
    if (config.aliases.includes(key)) return config;
  }
  return undefined;
}

/** Owner of a normalized fence tag, built-in first (ADR-049 arbitration). */
export function blockLanguageOwnerForTag(
  tag: string,
): BlockLanguageDescriptor | PluginBlockLanguageConfig | undefined {
  const key = normalizeBlockTag(tag);
  return builtinBlockLanguageForTag(key) ?? pluginOwnerForTag(key);
}

/** True when a fence tag is reserved by a built-in or registered block language. */
export function isBlockLanguageTag(tag: string): boolean {
  return blockLanguageOwnerForTag(tag) !== undefined;
}

/** Fence info tag → typed node, derived from every alias of every language. */
export function blockLanguageFenceMap(): Record<string, string> {
  const map: Record<string, string> = {};
  for (const row of BUILTIN_BLOCK_LANGUAGES) {
    for (const alias of row.aliases) map[alias] = row.nodeName;
  }
  for (const config of pluginLanguages.values()) {
    for (const alias of config.aliases) map[alias] = config.nodeName;
  }
  return map;
}

/** Every typed node the single tagged-fence parser declares. */
export function blockLanguageNodeNames(): string[] {
  return [
    ...BUILTIN_BLOCK_LANGUAGES.map((row) => row.nodeName),
    ...nodeNameRefs.keys(),
  ];
}

/** True for a typed node emitted by a built-in or a registered block language. */
export function isBlockLanguageNode(name: string): boolean {
  return (
    BUILTIN_BLOCK_LANGUAGES.some((row) => row.nodeName === name) ||
    nodeNameRefs.has(name)
  );
}

function releaseNodeName(name: string): void {
  const count = (nodeNameRefs.get(name) ?? 0) - 1;
  if (count <= 0) nodeNameRefs.delete(name);
  else nodeNameRefs.set(name, count);
}

/**
 * Register a plugin block language in one call. The descriptor owns the
 * aliases, typed node and rendering payload; a built-in alias (or one owned by
 * another plugin) is rejected with the owning block language named in the
 * diagnostic, before any contribution is installed.
 */
export function registerBlockLanguage(
  config: PluginBlockLanguageConfig,
): BlockLanguageRegistration | null {
  const id = typeof config?.id === "string" ? config.id.trim() : "";
  if (!id) {
    return rejectPluginExtension(
      "block-language",
      "id must be a non-empty string.",
    );
  }
  const nodeName =
    typeof config.nodeName === "string" ? config.nodeName.trim() : "";
  if (!nodeName) {
    return rejectPluginExtension(
      "block-language",
      "nodeName must be a non-empty string.",
    );
  }
  if (!Array.isArray(config.aliases) || config.aliases.length === 0) {
    return rejectPluginExtension(
      "block-language",
      "aliases must be a non-empty array of fence tags.",
    );
  }
  const aliases = [
    ...new Set(
      config.aliases.map((alias) =>
        typeof alias === "string" ? normalizeBlockTag(alias) : "",
      ),
    ),
  ];
  if (aliases.some((alias) => alias.length === 0)) {
    return rejectPluginExtension(
      "block-language",
      "aliases must be non-empty fence tags.",
    );
  }
  for (const alias of aliases) {
    const builtinOwner = builtinBlockLanguageForTag(alias);
    if (builtinOwner) {
      return rejectPluginExtension(
        "block-language",
        `tag "${alias}" is reserved by the ${builtinOwner.id} block language.`,
      );
    }
    const pluginOwner = pluginOwnerForTag(alias);
    if (pluginOwner && pluginOwner.id !== id) {
      return rejectPluginExtension(
        "block-language",
        `tag "${alias}" is reserved by the ${pluginOwner.id} block language.`,
      );
    }
  }
  const existing = pluginLanguages.get(id);
  if (existing) {
    if (
      existing.nodeName !== nodeName ||
      existing.aliases.length !== aliases.length ||
      !aliases.every((alias) => existing.aliases.includes(alias))
    ) {
      return rejectPluginExtension(
        "block-language",
        `id "${id}" is already registered by a block language.`,
      );
    }
    // A plugin rebuild hands back the same language with a fresh rendering
    // payload. Replace the contribution rather than duplicating a claim.
    unregisterBlockLanguage(id);
  }

  const stored: PluginBlockLanguageConfig = {
    id,
    aliases,
    nodeName,
    className: config.className,
    template: config.template,
  };
  const spec = createPluginWidgetSpec({
    id,
    nodeName,
    className: stored.className,
    template: stored.template,
  });
  pluginLanguages.set(id, stored);
  nodeNameRefs.set(nodeName, (nodeNameRefs.get(nodeName) ?? 0) + 1);
  const registration: BlockLanguageRegistration = {
    config: stored,
    spec,
    // A rebuild replaces the map entry with a fresh config, so a stale
    // disposer unregisters nothing once a newer registration took its id.
    dispose: () => {
      if (pluginLanguages.get(id) === stored) unregisterBlockLanguage(id);
    },
  };
  return registration;
}

/** Remove a plugin block language: reservation, typed node and widget claim. */
export function unregisterBlockLanguage(id: string): void {
  const stored = pluginLanguages.get(id);
  if (!stored) return;
  pluginLanguages.delete(id);
  releaseNodeName(stored.nodeName);
}
