// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { useTemplatePickerStore } from "../store";
import { mountTemplatePicker } from "./Picker.native";

describe("native TemplatePicker", () => {
  beforeAll(() => {
    if (typeof Element.prototype.getAnimations !== "function") {
      Element.prototype.getAnimations = () => [];
    }
  });

  afterEach(() => {
    useTemplatePickerStore.setState({
      isOpen: false,
      templates: [],
      isLoading: false,
      error: null,
    });
    document.body.innerHTML = "";
  });

  it("mounts the controller lazily while the picker store is open", async () => {
    const handle = mountTemplatePicker();
    expect(document.querySelector("[data-palette]")).toBeNull();

    useTemplatePickerStore.setState({
      isOpen: true,
      templates: ["daily.md", "meeting.md"],
      isLoading: false,
      error: null,
    });
    const input = document.querySelector<HTMLInputElement>(
      'input[aria-controls="template-picker-results"]',
    );
    expect(input).not.toBeNull();
    expect(document.getElementById("template-picker-results")).not.toBeNull();

    useTemplatePickerStore.getState().close();
    await Promise.resolve();
    await Promise.resolve();
    expect(document.querySelector("[data-palette]")).toBeNull();
    handle.destroy();
  });
});
