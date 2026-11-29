import { describe, expect, it } from "vitest";
import {
  removeFrontmatterProperty,
  upsertFrontmatterProperty,
} from "./frontmatter";
const NOTE = "---\ntitle: Alpha\nstatus: done\n---\n# Alpha\nBody text.\n";

describe("upsertFrontmatterProperty", () => {
  it("replaces an existing key line", () => {
    const out = upsertFrontmatterProperty(NOTE, "status", { type: "text", value: "todo" });
    expect(out).toBe("---\ntitle: Alpha\nstatus: \"todo\"\n---\n# Alpha\nBody text.\n");
  });

  it("appends a new key when absent", () => {
    const out = upsertFrontmatterProperty(NOTE, "rating", { type: "number", value: 3 });
    expect(out).toBe("---\ntitle: Alpha\nstatus: done\nrating: 3\n---\n# Alpha\nBody text.\n");
  });

  it("deletes a property when given an empty text value", () => {
    const out = upsertFrontmatterProperty(NOTE, "status", { type: "text", value: "" });
    expect(out).toBe("---\ntitle: Alpha\n---\n# Alpha\nBody text.\n");
  });

  it("serializes checkboxes and links", () => {
    expect(upsertFrontmatterProperty(NOTE, "flag", { type: "checkbox", value: true })).toContain("flag: true");
    expect(upsertFrontmatterProperty(NOTE, "link", { type: "link", name: "Alpha", path: "alpha.md" })).toContain("link: \"[[Alpha]]\"");
  });

  it("creates a block when the note has none", () => {
    const out = upsertFrontmatterProperty("# Just a note\n", "status", { type: "text", value: "x" });
    expect(out).toBe("---\nstatus: \"x\"\n---\n# Just a note\n");
  });

  it("updates a CRLF note in place instead of prepending a second block", () => {
    const note = "---\r\ntitle: Alpha\r\nstatus: done\r\n---\r\n# Alpha\r\nBody text.\r\n";
    const out = upsertFrontmatterProperty(note, "status", {
      type: "text",
      value: "todo",
    });

    expect(out).toBe(
      "---\r\ntitle: Alpha\r\nstatus: \"todo\"\r\n---\r\n# Alpha\r\nBody text.\r\n",
    );
    expect(out.match(/^---\r\n/g)).toHaveLength(1);
  });

  it("keeps a leading BOM before the existing block", () => {
    const note = "\uFEFF---\ntitle: Alpha\nstatus: done\n---\n# Alpha\n";
    const out = upsertFrontmatterProperty(note, "status", {
      type: "text",
      value: "todo",
    });

    expect(out).toBe("\uFEFF---\ntitle: Alpha\nstatus: \"todo\"\n---\n# Alpha\n");
    expect(out.match(/^---/g)).toBeNull();
  });

  it("keeps a BOM and CRLF bytes together", () => {
    const note = "\uFEFF---\r\ntitle: Alpha\r\nstatus: done\r\n---\r\n# Alpha\r\n";
    const out = upsertFrontmatterProperty(note, "status", {
      type: "text",
      value: "todo",
    });
    expect(out).toBe(
      "\uFEFF---\r\ntitle: Alpha\r\nstatus: \"todo\"\r\n---\r\n# Alpha\r\n",
    );
  });

  it("keeps a dot closer and appends a key before it", () => {
    const note = "---\ntitle: Alpha\n...\n# Alpha\n";
    const out = upsertFrontmatterProperty(note, "rating", {
      type: "number",
      value: 3,
    });

    expect(out).toBe("---\ntitle: Alpha\nrating: 3\n...\n# Alpha\n");
  });

  it("removes a key from a CRLF block without changing line endings", () => {
    const note = "---\r\ntitle: Alpha\r\nstatus: done\r\n---\r\n# Alpha\r\n";
    const out = removeFrontmatterProperty(note, "status");
    expect(out).toBe("---\r\ntitle: Alpha\r\n---\r\n# Alpha\r\n");
  });

  it("prepends for padded, four-dash, and EOF-closer non-blocks", () => {
    const cases = [
      "--- \ntitle: Alpha\n---\nbody\n",
      " ---\ntitle: Alpha\n---\nbody\n",
      "----\ntitle: Alpha\n----\nbody\n",
      "---\ntitle: Alpha\n---",
    ];
    for (const note of cases) {
      expect(upsertFrontmatterProperty(note, "status", {
        type: "text",
        value: "todo",
      })).toBe(`---\nstatus: "todo"\n---\n${note}`);
    }
  });

  it("keeps a BOM at byte 0 when creating a block", () => {
    const out = upsertFrontmatterProperty("\uFEFF# Note\n", "status", {
      type: "text",
      value: "x",
    });
    expect(out).toBe("\uFEFF---\nstatus: \"x\"\n---\n# Note\n");
  });

  it("uses CRLF for a new block in a CRLF note", () => {
    const out = upsertFrontmatterProperty("# Note\r\n", "status", {
      type: "text",
      value: "x",
    });
    expect(out).toBe("---\r\nstatus: \"x\"\r\n---\r\n# Note\r\n");
  });
});
