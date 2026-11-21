import { describe, expect, it } from "vitest";
import { upsertFrontmatterProperty } from "./frontmatter";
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
});

