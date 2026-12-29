import { basaltNoteUri } from "@workspace/utils/pure";
import { DRAWING_WIKI_LINK_RE } from "../constants";
import {
  formatTransclusionLink,
  parseTransclusionRef,
} from "../transclusion/types";
import type { ExcalidrawElementStub } from "../types";

/**
 * Decorate text elements whose content parses as a `[[wiki]]` link or
 * `![[transclusion]]` embed. Pure function over the elements array: returns
 * the original array when nothing needs decorating.
 */
export function decorateWikiLinks(
  elements: readonly ExcalidrawElementStub[],
): readonly ExcalidrawElementStub[] {
  let changed = false;
  const next = elements.map((el) => {
    if (el.type !== "text" || typeof el.text !== "string") return el;
    const link = el.link as unknown;
    if (typeof link === "string" && link.length > 0) return el;
    const transclusion = parseTransclusionRef(el.text);
    if (transclusion) {
      changed = true;
      const existingCustom =
        typeof el.customData === "object" && el.customData !== null
          ? (el.customData as Record<string, unknown>)
          : {};
      return {
        ...el,
        link: formatTransclusionLink(transclusion),
        customData: {
          ...existingCustom,
          transclusion,
        },
      };
    }
    const match = DRAWING_WIKI_LINK_RE.exec(el.text);
    if (!match) return el;
    changed = true;
    return {
      ...el,
      link: basaltNoteUri(match[1].trim()),
    };
  });
  return changed ? next : elements;
}
