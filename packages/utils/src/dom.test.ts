// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { isEditableTarget } from "./dom";

describe("isEditableTarget", () => {
  it("accepts inputs, textareas and contenteditable hosts", () => {
    expect(isEditableTarget(document.createElement("input"))).toBe(true);
    expect(isEditableTarget(document.createElement("textarea"))).toBe(true);
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    expect(isEditableTarget(editable)).toBe(true);
  });

  it("rejects plain elements, non-elements and null", () => {
    expect(isEditableTarget(document.createElement("div"))).toBe(false);
    expect(isEditableTarget({} as EventTarget)).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });
});
