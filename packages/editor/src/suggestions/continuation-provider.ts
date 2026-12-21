import type {
  CompletionContext,
  CompletionResult,
} from "@codemirror/autocomplete";
import type { NoteOutline } from "../preview/outline";
import type { SuggestionProvider } from "./types";
import type { LinkCompletion } from "./link-rows";
import { wikilinkContextAt } from "./link-context";
import { acceptLinkRow, applyLinkAcceptance } from "./link-accept";
import {
  clearWikilinkContinuation,
  setAcceptTrigger,
  wikilinkContinuationField,
} from "./state";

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
      // A link that already carries a subpath (or alias) is not in the
      // continuation state: writing `${target}#${heading}` over the target
      // range would fold the new heading into the existing subpath.
      if (
        !link ||
        link.stage !== "target" ||
        link.subpath !== null ||
        link.query !== continuation.target
      )
        return null;
      const target = continuation.target;
      const outline = await onFetchNoteOutline(target);
      const accept = (
        view: Parameters<typeof applyLinkAcceptance>[0],
        insert: string,
        from: number,
        to: number,
      ) => {
        acceptLinkRow(view, link, from, to, "subpath", insert);
      };
      const options: LinkCompletion[] = [];
      const headingPaths = outline.headingPaths ?? outline.headings;
      headingPaths.slice(0, 20).forEach((path) => {
        options.push({
          label: `#${path}`,
          detail: "Heading",
          stage: "subpath",
          apply: (view, _completion, from, to) => {
            accept(view, `${target}#${path}`, from, to);
          },
        });
      });
      for (const block of outline.blocks.slice(0, 20)) {
        options.push({
          label: `#^${block}`,
          detail: "Block",
          stage: "subpath",
          apply: (view, _completion, from, to) => {
            accept(view, `${target}#^${block}`, from, to);
          },
        });
      }
      if (link.alias === null) {
        options.push({
          label: "| Alias / display text",
          detail: "Display text",
          stage: "alias",
          apply: (view, _completion, from, to) => {
            applyLinkAcceptance(
              view,
              link,
              from,
              to,
              `${target}|`,
              [
                setAcceptTrigger.of(null),
                clearWikilinkContinuation.of(null),
              ],
              true,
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
