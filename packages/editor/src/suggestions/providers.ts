import type {
  Completion,
  CompletionContext,
  CompletionResult,
} from "@codemirror/autocomplete";
import type { FetchLinksFn, FetchTagsFn } from "../types";
import type { NoteOutline } from "../preview/outline";
import type { SuggestionProvider } from "./types";
import { applyWrite } from "../write";
import { wikilinkContextAt } from "./link-context";
import { linkRow, type LinkCompletion } from "./link-rows";
import { acceptLinkRow, applyLinkAcceptance } from "./link-accept";
import { clearWikilinkContinuation, setAcceptTrigger } from "./state";

const TAG_PATTERN = /#([^\s]*)/;

/** `[[query` — notes, folders and assets. */
export function createWikilinkTargetProvider(
  onFetchLinks: FetchLinksFn,
): SuggestionProvider {
  return {
    id: "wikilink-target",
    priority: 20,
    async provide(
      context: CompletionContext,
    ): Promise<CompletionResult | null> {
      const link = wikilinkContextAt(context.state, context.pos);
      if (!link || link.stage !== "target") return null;
      const query = link.query;
      const results = await onFetchLinks(query);
      const options: LinkCompletion[] = results.map((res) => {
        const row = linkRow(res, query);
        return {
          label: row.label,
          type: row.kind,
          detail: row.detail,
          linkKind: row.kind,
          linkMatch: row.match,
          stage: "target",
          apply: (view, _completion, from, to) => {
            acceptLinkRow(view, link, from, to, "target", row.insert);
          },
        };
      });

      const raw = query.trim();
      if (options.length === 0 && raw) {
        options.push({
          label: `Create link “${raw}”`,
          type: "note",
          detail: "Unresolved link",
          linkKind: "note",
          unresolved: true,
          apply: (view, _completion, from, to) => {
            applyLinkAcceptance(view, link, from, to, raw, [
              setAcceptTrigger.of(null),
              clearWikilinkContinuation.of(null),
            ]);
          },
        });
      }

      return {
        from: link.targetFrom,
        to: link.targetTo,
        options,
        filter: false,
        getMatch: (completion) =>
          (completion as LinkCompletion).linkMatch ?? [],
      };
    },
  };
}

/** `[[Note#heading` / `[[Note#^block` — subpaths of an existing note. */
export function createWikilinkSubpathProvider(
  onFetchNoteOutline: (target: string) => Promise<NoteOutline>,
): SuggestionProvider {
  return {
    id: "wikilink-subpath",
    priority: 30,
    async provide(
      context: CompletionContext,
    ): Promise<CompletionResult | null> {
      const link = wikilinkContextAt(context.state, context.pos);
      if (!link || link.stage !== "subpath") return null;
      const target = link.target;
      const query = link.subpathQuery;
      const outline = await onFetchNoteOutline(target);
      const accept = (
        view: Parameters<typeof applyLinkAcceptance>[0],
        insert: string,
        from: number,
        to: number,
      ) => {
        acceptLinkRow(view, link, from, to, "subpath", insert);
      };
      // Nested heading paths are built from the canonical scan, so a query
      // like `Parent#Ch` matches the same chain navigation resolves. Each
      // component was cleaned when the path was built.
      const headingPaths = outline.headingPaths ?? outline.headings;
      const options: LinkCompletion[] = [
        ...headingPaths
          .filter((path) => path.toLowerCase().includes(query))
          .map(
            (path): LinkCompletion => ({
              label: `#${path}`,
              detail: "Heading",
              stage: "subpath",
              apply: (view, _completion, from, to) =>
                accept(view, path, from, to),
            }),
          ),
        ...outline.blocks
          .filter((value) => value.toLowerCase().includes(query))
          .map(
            (block): LinkCompletion => ({
              label: `#^${block}`,
              detail: "Block",
              stage: "subpath",
              apply: (view, _completion, from, to) =>
                accept(view, `^${block}`, from, to),
            }),
          ),
      ];
      return {
        from: link.subpathFrom,
        to: link.subpathTo,
        options,
        filter: false,
      };
    },
  };
}

/** `#tag` — tags already present in the vault. */
export function createTagProvider(
  onFetchTags: FetchTagsFn,
): SuggestionProvider {
  return {
    id: "tag",
    priority: 10,
    async provide(
      context: CompletionContext,
    ): Promise<CompletionResult | null> {
      const tagMatch = context.matchBefore(TAG_PATTERN);
      if (!tagMatch) return null;
      const line = context.state.doc.lineAt(context.pos);
      // A tag must be at the start of a line or preceded by whitespace (e.g. not in URLs like foo#bar)
      if (
        tagMatch.from > line.from &&
        !/\s/.test(line.text[tagMatch.from - line.from - 1])
      ) {
        return null;
      }
      const beforeCursor = line.text.slice(0, context.pos - line.from);
      // Line-start hashes are Markdown heading syntax (H1-H6), not tags. Avoid
      // starting the async tag provider while the user is typing a heading.
      if (/^\s{0,3}#{1,6}\s*$/.test(beforeCursor)) return null;
      const query = tagMatch.text.slice(1); // skip `#`
      const results = await onFetchTags(query);
      return {
        from: tagMatch.from + 1, // Start replacing after `#`
        options: results.map(
          (res) =>
            ({
              label: res,
              type: "keyword",
              apply: (view, _completion, from, to) => {
                applyWrite(view, {
                  changes: [{ from, to, insert: res }],
                  selection: "after-last",
                  postfix: "space",
                  userEvent: "input.complete",
                });
              },
            }) as Completion,
        ),
        filter: false,
      };
    },
  };
}
