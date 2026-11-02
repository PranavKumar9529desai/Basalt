import { describe, it, expect } from "vitest";
import {
  classifyRecentPath,
  collectRecentPath,
  type RecentQuotas,
} from "./recentQuota";

describe("recentQuota", () => {
  it("classifies file paths into proper quota types", () => {
    expect(classifyRecentPath("notes/todo.md")).toBe("md");
    expect(classifyRecentPath("notes/todo.markdown")).toBe("md");
    expect(classifyRecentPath("diagrams/arch.canvas")).toBe("canvas");
    expect(classifyRecentPath("diagrams/sketch.excalidraw.md")).toBe("canvas");
    expect(classifyRecentPath("assets/photo.png")).toBe("image");
    expect(classifyRecentPath("assets/hero.jpg")).toBe("image");
    expect(classifyRecentPath("assets/vector.svg")).toBe("image");
    expect(classifyRecentPath("docs/spec.pdf")).toBe("other");
  });

  it("pushes a new path to the front without duplicates", () => {
    const list = ["notes/a.md", "notes/b.md"];
    const next = collectRecentPath(list, "notes/c.md");
    expect(next).toEqual(["notes/c.md", "notes/a.md", "notes/b.md"]);
  });

  it("moves an existing path to the front", () => {
    const list = ["notes/a.md", "notes/b.md", "notes/c.md"];
    const next = collectRecentPath(list, "notes/b.md");
    expect(next).toEqual(["notes/b.md", "notes/a.md", "notes/c.md"]);
  });

  it("no-ops if the path is already first", () => {
    const list = ["notes/a.md", "notes/b.md"];
    const next = collectRecentPath(list, "notes/a.md");
    expect(next).toEqual(list);
  });

  it("enforces type quotas so image flood cannot evict markdown notes", () => {
    const customQuotas: RecentQuotas = {
      md: 3,
      canvas: 2,
      image: 2,
      other: 1,
    };

    const initial = [
      "notes/note1.md",
      "notes/note2.md",
      "notes/note3.md",
    ];

    // Push 5 images sequentially
    let current = initial;
    for (let i = 1; i <= 5; i++) {
      current = collectRecentPath(current, `assets/img${i}.png`, customQuotas);
    }

    // Should only keep max 2 images + 3 markdown notes
    const images = current.filter((p) => p.endsWith(".png"));
    const notes = current.filter((p) => p.endsWith(".md"));

    expect(images).toHaveLength(2);
    expect(images).toEqual(["assets/img5.png", "assets/img4.png"]);
    expect(notes).toEqual([
      "notes/note1.md",
      "notes/note2.md",
      "notes/note3.md",
    ]);
  });
});
