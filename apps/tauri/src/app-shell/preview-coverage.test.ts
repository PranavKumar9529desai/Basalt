import { describe, expect, it } from "vitest";
import { previewRegistry, viewRegistry } from "@workspace/views";
import type { DocumentKind } from "@workspace/views";
// Side-effect import: the boot-time registration list.
import "./registrations";

/** Kinds that must never fall back to raw markdown in the search pane. */
const RICH_PREVIEW_KINDS: Exclude<DocumentKind, "markdown">[] = [
  "canvas",
  "drawing",
  "kanban",
  "calendar",
];

describe("search preview coverage", () => {
  it("every non-markdown document kind declares a rich preview", () => {
    for (const kind of RICH_PREVIEW_KINDS) {
      expect(
        previewRegistry.get(kind),
        `${kind} has no preview — it would render the raw file as markdown`,
      ).toBeDefined();
    }
  });

  it("registers the leaves those previews speak for", () => {
    for (const kind of RICH_PREVIEW_KINDS) {
      expect(viewRegistry.get(kind), `${kind} leaf is not registered`).toBeDefined();
    }
  });
});
