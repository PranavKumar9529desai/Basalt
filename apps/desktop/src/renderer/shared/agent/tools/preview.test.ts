/**
 * `preview_state` / `editor_select` failure contract.
 *
 * Both are debug tools, so the failure that matters is a confident lie: an
 * empty payload read as "nothing concealed" when there was no editor at all.
 * The decoration summary itself is pinned in
 * `packages/editor/tests/preview/inspect.test.ts`.
 */
import { describe, expect, it } from "vitest";
import {
  editorMove,
  editorSelect,
  previewReflow,
  previewState,
} from "./preview";
import { noteOpen } from "./workspace";

describe("preview tools without an editor", () => {
  it("preview_state throws with the note it could not resolve", () => {
    expect(() => previewState({})).toThrow(/no editor view for the active note/);
    expect(() => previewState({ path: "Missing.md" })).toThrow(
      /no editor view for Missing\.md/,
    );
  });

  it("editor_select throws before moving anything", () => {
    expect(() => editorSelect({ line: 1 })).toThrow(
      /editor_select: no editor view for the active note/,
    );
  });

  it("note_open rejects an empty path instead of opening the vault root", async () => {
    await expect(noteOpen({ path: "  " })).rejects.toThrow(
      /note_open: `path` is required/,
    );
  });

  it("editor_move rejects an unsupported key before touching the editor", async () => {
    await expect(editorMove({ key: "KeyA" })).rejects.toThrow(
      /editor_move: unsupported key "KeyA"/,
    );
  });

  it("preview_reflow rejects instead of reporting a clean geometry", async () => {
    await expect(previewReflow({})).rejects.toThrow(
      /preview_reflow: no editor view for the active note/,
    );
  });
});
