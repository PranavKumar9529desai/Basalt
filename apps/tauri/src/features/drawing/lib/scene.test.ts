import { describe, expect, it } from "vitest";
import {
  haveElementsChanged,
  haveFilesChanged,
  makeEmptySceneJson,
  CANVAS_BG,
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

describe("scene.ts haveElementsChanged", () => {
  it("returns false for same element array reference", () => {
    const el = [createStubElement("e1")];
    expect(haveElementsChanged(el, el)).toBe(false);
  });

  it("returns false for identical elements across different array instances", () => {
    const e1 = createStubElement("e1", 1, 100);
    const e2 = createStubElement("e2", 1, 200);
    const prev = [e1, e2];
    const next = [e1, e2];
    expect(haveElementsChanged(prev, next)).toBe(false);
  });

  it("returns true when length changes", () => {
    const e1 = createStubElement("e1");
    const e2 = createStubElement("e2");
    expect(haveElementsChanged([e1], [e1, e2])).toBe(true);
    expect(haveElementsChanged([e1, e2], [e1])).toBe(true);
  });

  it("returns true when element id changes", () => {
    const e1 = createStubElement("e1");
    const e2 = createStubElement("e2");
    expect(haveElementsChanged([e1], [e2])).toBe(true);
  });

  it("returns true when version or versionNonce changes", () => {
    const e1 = createStubElement("e1", 1, 100);
    const e1UpdatedVersion = createStubElement("e1", 2, 100);
    expect(haveElementsChanged([e1], [e1UpdatedVersion])).toBe(true);

    const e1UpdatedNonce = createStubElement("e1", 1, 101);
    expect(haveElementsChanged([e1], [e1UpdatedNonce])).toBe(true);
  });

  it("returns true when isDeleted changes", () => {
    const e1 = createStubElement("e1", 1, 100, false);
    const e1Deleted = createStubElement("e1", 1, 100, true);
    expect(haveElementsChanged([e1], [e1Deleted])).toBe(true);
  });
});

describe("scene.ts haveFilesChanged", () => {
  it("returns false for identical references", () => {
    const files = { f1: { mimeType: "image/png" } };
    expect(haveFilesChanged(files, files)).toBe(false);
  });

  it("returns false for undefined comparisons", () => {
    expect(haveFilesChanged(undefined, undefined)).toBe(false);
  });

  it("returns true when one is defined and the other is not", () => {
    expect(haveFilesChanged({ f1: 1 }, undefined)).toBe(true);
    expect(haveFilesChanged(undefined, { f1: 1 })).toBe(true);
  });

  it("returns false for shallowly equal dictionaries", () => {
    const f1 = { mime: "png" };
    expect(haveFilesChanged({ a: f1 }, { a: f1 })).toBe(false);
  });

  it("returns true when keys differ or values differ", () => {
    expect(haveFilesChanged({ a: 1 }, { a: 1, b: 2 })).toBe(true);
    expect(haveFilesChanged({ a: 1 }, { a: 2 })).toBe(true);
  });
});
