import {
  Facet,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
} from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type {
  CompletionContext,
  CompletionResult,
} from "@codemirror/autocomplete";
import type { SuggestionProvider } from "./types";

interface RegisteredProvider {
  readonly provider: SuggestionProvider;
  /** Unique per registration (not per view), so an effect can only remove the
   * entry that produced it. */
  readonly token: number;
}

export const addSuggestionProvider = StateEffect.define<RegisteredProvider>();
export const removeSuggestionProvider = StateEffect.define<number>();

let nextToken = 1;

/** Seed values for the registry. A facet rather than `StateField.init` so any
 * number of `suggestionProviders()` calls compose instead of silently
 * clobbering each other (the first `init` wins). */
const suggestionSeedFacet = Facet.define<
  SuggestionProvider,
  readonly SuggestionProvider[]
>({
  combine: (values) => values,
});

/**
 * Runtime registry of suggestion providers. State-held rather than a module
 * array so each editor owns its registrations and teardown is an effect.
 */
export const suggestionProvidersField = StateField.define<
  readonly RegisteredProvider[]
>({
  create: (state) =>
    state
      .facet(suggestionSeedFacet)
      .map((provider) => ({ provider, token: nextToken++ })),
  update(entries, tr) {
    let next = entries;
    for (const effect of tr.effects) {
      if (effect.is(addSuggestionProvider)) next = [...next, effect.value];
      else if (effect.is(removeSuggestionProvider))
        next = next.filter((entry) => entry.token !== effect.value);
    }
    return next;
  },
});

/** Seed the registry with providers fixed at extension-build time. Repeated
 * calls add to the registry; they do not replace earlier seeds. */
export function suggestionProviders(
  providers: readonly SuggestionProvider[],
): Extension {
  return [
    suggestionProvidersField,
    ...providers.map((provider) => suggestionSeedFacet.of(provider)),
  ];
}

/** Providers in the order they are consulted: priority descending, registration order on ties. */
export function suggestionProviderList(
  state: EditorState,
): readonly SuggestionProvider[] {
  const entries = state.field(suggestionProvidersField, false) ?? [];
  return [...entries]
    .sort(
      (a, b) => b.provider.priority - a.provider.priority || a.token - b.token,
    )
    .map((entry) => entry.provider);
}

/** The single `autocompletion` override: first non-null provider result wins.
 * A provider that throws is treated as `null`, so one failing source cannot
 * disable every other completion. */
export async function resolveSuggestionResult(
  context: CompletionContext,
): Promise<CompletionResult | null> {
  for (const provider of suggestionProviderList(context.state)) {
    // A slow provider means the user kept typing; CodeMirror marks the context
    // aborted and any further provider would answer a dead cursor position.
    if (context.aborted) return null;
    let result: CompletionResult | null;
    try {
      result = await provider.provide(context);
    } catch (error) {
      console.warn(`suggestion provider "${provider.id}" failed`, error);
      continue;
    }
    if (context.aborted) return null;
    if (result) return result;
  }
  return null;
}

export interface SuggestionProviderRegistration {
  dispose(): void;
}

/** Add a provider to a live editor; call `dispose()` on teardown. */
export function registerSuggestionProvider(
  view: EditorView,
  provider: SuggestionProvider,
): SuggestionProviderRegistration {
  if (!view.state.field(suggestionProvidersField, false)) {
    throw new Error(
      "registerSuggestionProvider requires the suggestion provider registry in the editor extensions",
    );
  }
  const token = nextToken++;
  view.dispatch({ effects: addSuggestionProvider.of({ provider, token }) });
  return {
    dispose() {
      view.dispatch({ effects: removeSuggestionProvider.of(token) });
    },
  };
}
