/**
 * Block-language registry: descriptor rows joined with the widget that
 * renders each typed node. `editor-groups.ts` builds the built-in rendering
 * contributions from this one list, so edit and reading surfaces share it.
 */
import type { AnyBlockWidgetSpec } from "../block-widgets/contract";
import { dqlBlockSpec } from "../block-widgets/dql-widget";
import { mermaidBlockSpec } from "../block-widgets/mermaid-widget";
import { taskQueryBlockSpec } from "../block-widgets/task-query-widget";
import {
  BUILTIN_BLOCK_LANGUAGES,
  type BlockLanguageDescriptor,
} from "./block-language-data";

export type { BlockLanguageDescriptor } from "./block-language-data";
export {
  claimBlockLanguage,
  isBlockLanguageTag,
} from "./block-language-data";

/** A descriptor with its widget contribution resolved (ADR-049 arbitration
 *  keeps the spec's own precedence and registration order). */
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
