import { describe, expect, it } from "vitest";
import {
  checkBarrelSurface,
  parseBarrelExports,
  WORKSPACE_BARREL_ALLOWLIST,
} from "./check-workspace-barrel-surface.mjs";

/** The exact current narrowed barrel (37 lines) — the allowlist's snapshot. */
const CURRENT_BARREL = `export { WorkspaceItem, WorkspaceParent } from "./core/WorkspaceItem";
export { WorkspaceSplit, WorkspaceRoot, type SplitDirection, type WorkspaceSplitOptions } from "./core/WorkspaceSplit";
export {
  WorkspaceSidedock,
  type SidedockSide,
  type WorkspaceSidedockOptions,
} from "./core/WorkspaceSidedock";
export { WorkspaceTabs, type WorkspacePaneAction, type WorkspaceTabsOptions } from "./core/WorkspaceTabs";
export { WorkspaceLeaf, type SetViewStateOptions, type WorkspaceLeafOptions } from "./core/WorkspaceLeaf";
export {
  WorkspaceRibbon,
  type RibbonButtonOptions,
  type RibbonItemIcon,
  type RibbonItemRegistration,
  type WorkspaceRibbonItem,
} from "./core/WorkspaceRibbon";
export {
  Workspace,
  type GetLeafOptions,
  type WorkspaceOptions,
  type WorkspacePaneDirection,
  type WorkspacePersistenceLike,
  type WorkspaceSide,
  type WorkspaceViewsLike,
} from "./core/Workspace";
export type {
  WorkspaceActiveLeafPayload,
  WorkspaceEventMap,
  WorkspaceEventSink,
  WorkspaceEventTopic,
  WorkspaceLayoutChangeKind,
  WorkspaceTabsChangedPayload,
} from "./core/workspaceEvents";
export {
  WORKSPACE_SNAPSHOT_VERSION,
  type WorkspaceSnapshotV4,
  type WorkspaceVaultTree,
} from "./persistence/schema";
export { DragController, type DragControllerOptions } from "./dnd/DragController";
`;

describe("check-workspace-barrel-surface", () => {
  it("passes the exact current narrowed barrel", () => {
    expect(checkBarrelSurface(CURRENT_BARREL, "index.ts")).toEqual([]);
  });

  it("parses all 38 curated exports from the current barrel", () => {
    const { names, starExports } = parseBarrelExports(CURRENT_BARREL);
    expect(starExports).toEqual([]);
    expect(names).toHaveLength(38);
    expect(new Set(names)).toEqual(WORKSPACE_BARREL_ALLOWLIST);
  });

  it("fails when an internal scroll helper leaks through the barrel", () => {
    const problems = checkBarrelSurface(
      `${CURRENT_BARREL}export { snapshotScrollOffsets } from "./core/scrollOffsets";\n`,
      "index.ts",
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("WORKSPACE_BARREL_LEAK");
    expect(problems[0]).toContain('"snapshotScrollOffsets"');
  });

  it("fails on other internal helpers leaking one at a time", () => {
    for (const leaked of [
      "rectContains",
      "createDomElement",
      "normalizeLayoutTree",
    ]) {
      const problems = checkBarrelSurface(
        `${CURRENT_BARREL}export { ${leaked} } from "./core/internal";\n`,
        "index.ts",
      );
      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain(`"${leaked}"`);
    }
  });

  it("fails when a curated export is dropped from the barrel", () => {
    const shrunk = CURRENT_BARREL.replace(
      'export { DragController, type DragControllerOptions } from "./dnd/DragController";\n',
      "",
    );
    const problems = checkBarrelSurface(shrunk, "index.ts");
    expect(problems).toHaveLength(2);
    expect(problems[0]).toContain("WORKSPACE_BARREL_MISSING");
    expect(problems[0]).toContain('"DragController"');
  });

  it("fails on a star re-export, which cannot be allowlisted", () => {
    const problems = checkBarrelSurface(
      `${CURRENT_BARREL}export * from "./core/internal";\n`,
      "index.ts",
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("WORKSPACE_BARREL_STAR_EXPORT");
    expect(problems[0]).toContain("./core/internal");
  });

  it("resolves aliases to the name consumers see", () => {
    const { names } = parseBarrelExports(
      'export { WorkspaceLeaf as PublicLeaf } from "./core/WorkspaceLeaf";\n',
    );
    expect(names).toEqual(["PublicLeaf"]);
  });

  it("ignores exports mentioned in comments", () => {
    const commented = `${CURRENT_BARREL}// export { snapshotScrollOffsets } from "./core/scrollOffsets";\n`;
    expect(checkBarrelSurface(commented, "index.ts")).toEqual([]);
  });
});
