import { describe, expect, it } from "vitest";
import { rankTemplatesByRecents, useTemplateRecentsStore } from "./store";

describe("rankTemplatesByRecents", () => {
  it("places recent templates at the top in recent order, remaining alphabetically", () => {
    const names = ["zebra.md", "meeting.md", "daily.md", "alpha.md"];
    const recents = ["daily.md", "zebra.md"];
    const sorted = rankTemplatesByRecents(names, recents);

    expect(sorted).toEqual(["daily.md", "zebra.md", "alpha.md", "meeting.md"]);
  });

  it("handles empty recents", () => {
    const names = ["meeting.md", "alpha.md"];
    expect(rankTemplatesByRecents(names, [])).toEqual(["alpha.md", "meeting.md"]);
  });
});

describe("useTemplateRecentsStore", () => {
  it("records recent templates and caps at 10 items", () => {
    useTemplateRecentsStore.getState().clearRecents();
    expect(useTemplateRecentsStore.getState().recentTemplates).toEqual([]);

    useTemplateRecentsStore.getState().recordRecent("t1.md");
    useTemplateRecentsStore.getState().recordRecent("t2.md");
    expect(useTemplateRecentsStore.getState().recentTemplates).toEqual(["t2.md", "t1.md"]);

    for (let i = 3; i <= 15; i++) {
      useTemplateRecentsStore.getState().recordRecent(`t${i}.md`);
    }
    const recents = useTemplateRecentsStore.getState().recentTemplates;
    expect(recents).toHaveLength(10);
    expect(recents[0]).toBe("t15.md");
  });
});
