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
import type { ComposerProvider } from "./types";

interface RegisteredProvider {
  readonly provider: ComposerProvider;
  /** Unique per registration (not per view), so an effect can only remove the
   * entry that produced it. */
  readonly token: number;
}

export const addComposerProvider = StateEffect.define<RegisteredProvider>();
export const removeComposerProvider = StateEffect.define<number>();

let nextToken = 1;

/** Seed values for the registry. A facet rather than `StateField.init` so any
 * number of `composerProviders()` calls compose instead of silently
 * clobbering each other (the first `init` wins). */
const composerSeedFacet = Facet.define<
  ComposerProvider,
  readonly ComposerProvider[]
>({
  combine: (values) => values,
});

/**
 * Runtime registry of composer providers. State-held rather than a module
 * array so each editor owns its registrations and teardown is an effect.
 */
export const composerProvidersField = StateField.define<
  readonly RegisteredProvider[]
>({
  create: (state) =>
    state
      .facet(composerSeedFacet)
      .map((provider) => ({ provider, token: nextToken++ })),
  update(entries, tr) {
    let next = entries;
    for (const effect of tr.effects) {
      if (effect.is(addComposerProvider)) next = [...next, effect.value];
      else if (effect.is(removeComposerProvider))
        next = next.filter((entry) => entry.token !== effect.value);
    }
    return next;
  },
});

/** Seed the registry with providers fixed at extension-build time. Repeated
 * calls add to the registry; they do not replace earlier seeds. */
export function composerProviders(
  providers: readonly ComposerProvider[],
): Extension {
  return [
    composerProvidersField,
    ...providers.map((provider) => composerSeedFacet.of(provider)),
  ];
}

/** Providers in the order they are consulted: priority descending, registration order on ties. */
export function composerProviderList(
  state: EditorState,
): readonly ComposerProvider[] {
  const entries = state.field(composerProvidersField, false) ?? [];
  return [...entries]
    .sort(
      (a, b) => b.provider.priority - a.provider.priority || a.token - b.token,
    )
    .map((entry) => entry.provider);
}

/** The single `autocompletion` override: first non-null provider result wins.
 * A provider that throws is treated as `null`, so one failing source cannot
 * disable every other completion. */
export async function resolveComposerResult(
  context: CompletionContext,
): Promise<CompletionResult | null> {
  for (const provider of composerProviderList(context.state)) {
    // A slow provider means the user kept typing; CodeMirror marks the context
    // aborted and any further provider would answer a dead cursor position.
    if (context.aborted) return null;
    let result: CompletionResult | null;
    try {
      result = await provider.provide(context);
    } catch (error) {
      console.warn(`composer provider "${provider.id}" failed`, error);
      continue;
    }
    if (context.aborted) return null;
    if (result) return result;
  }
  return null;
}

export interface ComposerProviderRegistration {
  dispose(): void;
}

/** Add a provider to a live editor; call `dispose()` on teardown. */
export function registerComposerProvider(
  view: EditorView,
  provider: ComposerProvider,
): ComposerProviderRegistration {
  if (!view.state.field(composerProvidersField, false)) {
    throw new Error(
      "registerComposerProvider requires the composer provider registry in the editor extensions",
    );
  }
  const token = nextToken++;
  view.dispatch({ effects: addComposerProvider.of({ provider, token }) });
  return {
    dispose() {
      view.dispatch({ effects: removeComposerProvider.of(token) });
    },
  };
}
