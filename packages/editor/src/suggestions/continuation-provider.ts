import type {
  CompletionContext,
  CompletionResult,
} from "@codemirror/autocomplete";
import type { NoteOutline } from "../preview/outline";
import type { SuggestionProvider } from "./types";
import type { LinkCompletion } from "./link-rows";
import { wikilinkContextAt } from "./link-context";
import { applyLinkAcceptance, acceptEffects } from "./link-accept";
import { wikilinkContinuationField } from "./state";

/** Continuation after Tab: headings/blocks of the accepted target or an alias. */
export function createWikilinkContinuationProvider(
  onFetchNoteOutline: (target: string) => Promise<NoteOutline>,
): SuggestionProvider {
  return {
    id: "wikilink-continuation",
    priority: 35,
    async provide(
      context: CompletionContext,
    ): Promise<CompletionResult | null> {
      const continuation = context.state.field(
        wikilinkContinuationField,
        false,
      );
      if (!continuation) return null;
      const link = wikilinkContextAt(context.state, context.pos);
      if (!link || link.subpath !== null || link.query !== continuation.target)
        return null;
      const target = continuation.target;
      const outline = await onFetchNoteOutline(target);
      const effects = (view: Parameters<typeof acceptEffects>[0]) =>
        acceptEffects(view, false, target).effects;
      const options: LinkCompletion[] = [];
      if (link.alias === null) {
        options.push({
          label: "| Alias / display text",
          detail: "Display text",
          continueOnTab: false,
          apply: (view, _completion, from, to) => {
            applyLinkAcceptance(
              view,
              link,
              from,
              to,
              `${target}|`,
              effects(view),
              true,
            );
          },
        });
      }
      for (const heading of outline.headings.slice(0, 20)) {
        options.push({
          label: `# ${heading}`,
          detail: "Heading",
          continueOnTab: false,
          apply: (view, _completion, from, to) => {
            applyLinkAcceptance(
              view,
              link,
              from,
              to,
              `${target}#${heading}`,
              effects(view),
            );
          },
        });
      }
      for (const block of outline.blocks.slice(0, 20)) {
        options.push({
          label: `^ ${block}`,
          detail: "Block",
          continueOnTab: false,
          apply: (view, _completion, from, to) => {
            applyLinkAcceptance(
              view,
              link,
              from,
              to,
              `${target}#^${block}`,
              effects(view),
            );
          },
        });
      }
      return {
        from: link.targetFrom,
        to: link.targetTo,
        options,
        filter: false,
      };
    },
  };
}
