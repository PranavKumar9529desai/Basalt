import type {
  CompletionContext,
  CompletionResult,
} from "@codemirror/autocomplete";

/**
 * One trigger source for the editor's single autocompletion `override`.
 *
 * Providers at the same caret position are tried in descending `priority`
 * order; the first non-null result wins and a `null` (or a rejected provider
 * being absent) falls through to the next. This is what lets an independent
 * plug-in add its own trigger without replacing the built-in wikilink/tag
 * sources (the `obsidian-tasks` #2780 failure mode).
 */
export interface SuggestionProvider {
  /** Stable identity for diagnostics and registration bookkeeping. */
  readonly id: string;
  /** Higher runs first. Negative priorities run after the built-ins. */
  readonly priority: number;
  provide(context: CompletionContext): SuggestionResult;
}

export type SuggestionResult =
  | CompletionResult
  | null
  | Promise<CompletionResult | null>;
