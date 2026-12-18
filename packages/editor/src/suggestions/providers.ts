import type {
  Completion,
  CompletionContext,
  CompletionResult,
} from "@codemirror/autocomplete";
import { dirname, stemOf } from "@workspace/utils";
import type { FetchLinksFn, FetchTagsFn } from "../types";
import type { NoteOutline } from "../preview/outline";
import type { SuggestionProvider } from "./types";
import { applyWrite } from "../write";

const LINK_PATTERN = /\[\[([^\]]*)/;
const TAG_PATTERN = /#([^\s]*)/;

/** `[[query` — notes and folders. */
export function createWikilinkTargetProvider(
  onFetchLinks: FetchLinksFn,
): SuggestionProvider {
  return {
    id: "wikilink-target",
    priority: 20,
    async provide(
      context: CompletionContext,
    ): Promise<CompletionResult | null> {
      const linkMatch = context.matchBefore(LINK_PATTERN);
      if (!linkMatch) return null;
      const results = await onFetchLinks(linkMatch.text.slice(2));
      return {
        from: linkMatch.from + 2, // Start replacing after `[[`
        options: results.map((res) => {
          // Obsidian parity: the label is the name without its extension, and
          // the muted second line is the *folder*, shown only when the entry
          // is nested. A vault-root note therefore renders as one clean line
          // instead of repeating its own filename underneath.
          const folder = dirname(res.path);
          return {
            label:
              res.type === "folder" ? `Folder · ${res.name}` : stemOf(res.name),
            type: "text",
            detail: folder || undefined,
            apply: (view, _completion, from, to) => {
              applyWrite(view, {
                changes: [{ from, to, insert: res.name }],
                selection: "after-last",
                postfix: "close-brackets",
                userEvent: "input.complete",
              });
            },
          } as Completion;
        }),
        filter: false,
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
      const linkMatch = context.matchBefore(LINK_PATTERN);
      if (!linkMatch || !linkMatch.text.includes("#")) return null;
      const linkText = linkMatch.text.slice(2);
      const hash = linkText.indexOf("#");
      const target = linkText.slice(0, hash);
      const rawQuery = linkText.slice(hash + 1);
      // The user may type `#^` to reach block ids; the ids themselves are
      // stored without the caret.
      const query = rawQuery.replace(/^\^/, "").toLowerCase();
      const outline = await onFetchNoteOutline(target);
      const options: Completion[] = [
        ...outline.headings
          .filter((value) => value.toLowerCase().includes(query))
          .map((heading): Completion => ({
            label: `#${heading}`,
            detail: "Heading",
            apply: (view, _completion, from, to) => {
              applyWrite(view, {
                changes: [{ from, to, insert: `${target}#${heading}` }],
                selection: "after-last",
                postfix: "close-brackets",
                userEvent: "input.complete",
              });
            },
          })),
        ...outline.blocks
          .filter((value) => value.toLowerCase().includes(query))
          .map((block): Completion => ({
            label: `#^${block}`,
            detail: "Block",
            apply: (view, _completion, from, to) => {
              applyWrite(view, {
                changes: [{ from, to, insert: `${target}#^${block}` }],
                selection: "after-last",
                postfix: "close-brackets",
                userEvent: "input.complete",
              });
            },
          })),
      ];
      return {
        from: linkMatch.from + 2,
        options,
        filter: false,
      };
    },
  };
}

/** `#tag` — tags already present in the vault. */
export function createTagProvider(onFetchTags: FetchTagsFn): SuggestionProvider {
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
