import { describe, expect, it } from "vitest";
import { rankTemplatesByRecents, useTemplatePickerStore } from "./store";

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

describe("useTemplatePickerStore recents", () => {
  it("records recent templates and caps at 10 items", () => {
    useTemplatePickerStore.getState().clearRecents();
    expect(useTemplatePickerStore.getState().recentTemplates).toEqual([]);

    useTemplatePickerStore.getState().recordRecent("t1.md");
    useTemplatePickerStore.getState().recordRecent("t2.md");
    expect(useTemplatePickerStore.getState().recentTemplates).toEqual(["t2.md", "t1.md"]);

    for (let i = 3; i <= 15; i++) {
      useTemplatePickerStore.getState().recordRecent(`t${i}.md`);
    }
    const recents = useTemplatePickerStore.getState().recentTemplates;
    expect(recents).toHaveLength(10);
    expect(recents[0]).toBe("t15.md");
  });
});
