import { describe, expect, it } from "vitest";
import { vaultRevisionHub } from "./revisionHub";

describe("vaultRevisionHub", () => {
  it("advances only the families in the batch", () => {
    vaultRevisionHub.reset();
    const before = {
      tree: vaultRevisionHub.revision("tree"),
      tags: vaultRevisionHub.revision("tags"),
      links: vaultRevisionHub.revision("links"),
      assets: vaultRevisionHub.revision("assets"),
    };

    vaultRevisionHub.apply({
      generation: 1,
      revision: 1,
      families: ["tags", "links"],
      paths: ["notes/a.md"],
    });

    expect(vaultRevisionHub.revision("tags")).toBe(before.tags + 1);
    expect(vaultRevisionHub.revision("links")).toBe(before.links + 1);
    expect(vaultRevisionHub.revision("tree")).toBe(before.tree);
    expect(vaultRevisionHub.revision("assets")).toBe(before.assets);
  });

  it("re-derives every family when the host revision is ahead", () => {
    vaultRevisionHub.reset();
    vaultRevisionHub.apply({
      generation: 3,
      revision: 5,
      families: ["tags"],
      paths: [],
    });
    const before = vaultRevisionHub.revision("tree");

    vaultRevisionHub.sync({ generation: 3, revision: 5 });
    expect(vaultRevisionHub.revision("tree")).toBe(before);

    vaultRevisionHub.sync({ generation: 3, revision: 9 });
    expect(vaultRevisionHub.revision("tree")).toBe(before + 1);
    expect(vaultRevisionHub.revision("assets")).toBe(1);
  });

  it("baselines an unseen host revision without refetching", () => {
    vaultRevisionHub.reset();
    vaultRevisionHub.sync({ generation: 4, revision: 12 });
    expect(vaultRevisionHub.revision("tags")).toBe(0);
    vaultRevisionHub.sync({ generation: 4, revision: 12 });
    expect(vaultRevisionHub.revision("tags")).toBe(0);
  });

  it("resets every family when the generation changes", () => {
    vaultRevisionHub.reset();
    vaultRevisionHub.apply({
      generation: 7,
      revision: 1,
      families: ["tags"],
      paths: [],
    });
    expect(vaultRevisionHub.revision("tags")).toBe(1);

    vaultRevisionHub.apply({
      generation: 8,
      revision: 1,
      families: ["assets"],
      paths: [],
    });

    expect(vaultRevisionHub.revision("tags")).toBe(0);
    expect(vaultRevisionHub.revision("assets")).toBe(0);
  });
});
