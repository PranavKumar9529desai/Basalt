import { beforeEach, describe, expect, it } from "vitest";
import {
  clearRecentTemplates,
  getRecentTemplates,
  recordRecentTemplate,
} from "./recentTemplates";

describe("recentTemplates", () => {
  beforeEach(() => {
    clearRecentTemplates();
  });

  it("returns empty array initially", () => {
    expect(getRecentTemplates()).toEqual([]);
  });

  it("records and returns recent templates newest-first", () => {
    recordRecentTemplate("meeting.md");
    recordRecentTemplate("daily.md");
    expect(getRecentTemplates()).toEqual(["daily.md", "meeting.md"]);
  });

  it("deduplicates and moves re-used template to front", () => {
    recordRecentTemplate("a.md");
    recordRecentTemplate("b.md");
    recordRecentTemplate("a.md");
    expect(getRecentTemplates()).toEqual(["a.md", "b.md"]);
  });

  it("caps recent templates at 10 items", () => {
    for (let i = 0; i < 15; i++) {
      recordRecentTemplate(`t${i}.md`);
    }
    const recents = getRecentTemplates();
    expect(recents.length).toBe(10);
    expect(recents[0]).toBe("t14.md");
  });
});
