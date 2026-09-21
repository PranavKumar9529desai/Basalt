import { describe, expect, it } from "vitest";
import {
  isSceneDirty,
  makeEmptySceneJson,
  CANVAS_BG,
  type SceneSnapshot,
} from "./scene";
import type { ExcalidrawElementStub } from "../types";

function createStubElement(
  id: string,
  version = 1,
  versionNonce = 100,
  isDeleted = false,
): ExcalidrawElementStub {
  return {
    id,
    type: "rectangle",
    x: 0,
    y: 0,
    width: 100,
    height: 80,
    version,
    versionNonce,
    isDeleted,
  };
}

function createSnapshot(
  elements: ExcalidrawElementStub[] = [],
  gridSize: number | null = 20,
  files: Record<string, unknown> = {},
): SceneSnapshot {
  return {
    elements,
    appState: { gridSize, viewBackgroundColor: CANVAS_BG },
    files,
  };
}

describe("scene.ts makeEmptySceneJson", () => {
  it("creates a valid empty scene json with transparent background", () => {
    const raw = makeEmptySceneJson();
    const parsed = JSON.parse(raw);
    expect(parsed.type).toBe("excalidraw");
    expect(parsed.version).toBe(2);
    expect(parsed.elements).toEqual([]);
    expect(parsed.appState.viewBackgroundColor).toBe(CANVAS_BG);
  });
});

describe("scene.ts isSceneDirty", () => {
  it("returns false for identical snapshot references", () => {
    const snap = createSnapshot([createStubElement("e1")]);
    expect(isSceneDirty(snap, snap)).toBe(false);
  });

  it("returns false when only camera position or zoom changes", () => {
    const e1 = createStubElement("e1");
    const prev: SceneSnapshot = {
      elements: [e1],
      appState: { scrollX: 0, scrollY: 0, zoom: { value: 1 }, gridSize: 20 },
      files: {},
    };
    const next: SceneSnapshot = {
      elements: [e1],
      appState: {
        scrollX: 100,
        scrollY: 50,
        zoom: { value: 1.5 },
        gridSize: 20,
      },
      files: {},
    };
    expect(isSceneDirty(prev, next)).toBe(false);
  });

  it("returns true when element is added or removed", () => {
    const e1 = createStubElement("e1");
    const e2 = createStubElement("e2");
    expect(isSceneDirty(createSnapshot([e1]), createSnapshot([e1, e2]))).toBe(
      true,
    );
    expect(isSceneDirty(createSnapshot([e1, e2]), createSnapshot([e1]))).toBe(
      true,
    );
  });

  it("returns true when element id, version, nonce, or isDeleted changes", () => {
    const e1 = createStubElement("e1", 1, 100);
    const e2 = createStubElement("e2", 1, 100);
    expect(isSceneDirty(createSnapshot([e1]), createSnapshot([e2]))).toBe(true);

    const e1NewVer = createStubElement("e1", 2, 100);
    expect(isSceneDirty(createSnapshot([e1]), createSnapshot([e1NewVer]))).toBe(
      true,
    );

    const e1NewNonce = createStubElement("e1", 1, 101);
    expect(
      isSceneDirty(createSnapshot([e1]), createSnapshot([e1NewNonce])),
    ).toBe(true);

    const e1Deleted = createStubElement("e1", 1, 100, true);
    expect(
      isSceneDirty(createSnapshot([e1]), createSnapshot([e1Deleted])),
    ).toBe(true);
  });

  it("returns true when gridSize changes", () => {
    const snap1 = createSnapshot([], 20);
    const snap2 = createSnapshot([], 40);
    expect(isSceneDirty(snap1, snap2)).toBe(true);
  });

  it("returns true when files dictionary changes", () => {
    const snap1 = createSnapshot([], 20, { a: 1 });
    const snap2 = createSnapshot([], 20, { a: 2 });
    const snap3 = createSnapshot([], 20, { a: 1, b: 2 });
    expect(isSceneDirty(snap1, snap2)).toBe(true);
    expect(isSceneDirty(snap1, snap3)).toBe(true);
  });
});
