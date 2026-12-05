import { describe, expect, it } from "vitest";
import { editorScroll, editorType } from "./editorActions";
import { editorDomAudit } from "./editorDomAudit";

describe("editor agent tools validation and failure contracts", () => {
  it("editorType rejects missing text", async () => {
    await expect(
      editorType({ text: "" }),
    ).rejects.toThrow(/cannot be empty/);
  });

  it("editorType rejects >200 chars in character-by-character type mode", async () => {
    await expect(
      editorType({ text: "a".repeat(201), mode: "type" }),
    ).rejects.toThrow(/caps at 200 chars/);
  });

  it("editorType throws when no editor view is open", async () => {
    await expect(
      editorType({ text: "hello", mode: "type" }),
    ).rejects.toThrow(/editor_type: no editor view for the active note/);
  });

  it("editorScroll rejects invalid target", async () => {
    await expect(
      editorScroll({ target: "sideways" }),
    ).rejects.toThrow(/invalid target "sideways"/);
  });

  it("editorScroll requires line for target line and deltaPx for target delta", async () => {
    await expect(editorScroll({ target: "line" })).rejects.toThrow(
      /requires a numeric `line`/,
    );
    await expect(editorScroll({ target: "delta" })).rejects.toThrow(
      /requires a numeric `deltaPx`/,
    );
  });

  it("editorScroll throws when no editor view is open", async () => {
    await expect(editorScroll({ target: "top" })).rejects.toThrow(
      /editor_scroll: no editor view for the active note/,
    );
  });

  it("editorDomAudit throws when no editor view is open", () => {
    expect(() => editorDomAudit({})).toThrow(
      /editor_dom_audit: no editor view for the active note/,
    );
  });
});
