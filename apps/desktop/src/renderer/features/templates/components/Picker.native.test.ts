// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { createTemplatesPresentation, type TemplatesPresentation } from "../store";
import { mountTemplatePicker } from "./Picker.native";

describe("native TemplatePicker", () => {
  let templates: TemplatesPresentation;

  beforeAll(() => {
    if (typeof Element.prototype.getAnimations !== "function") {
      Element.prototype.getAnimations = () => [];
    }
  });

  afterEach(() => {
    templates.dispose();
    document.body.innerHTML = "";
  });

  it("mounts the controller lazily while the picker store is open", async () => {
    templates = createTemplatesPresentation({
      listTemplateNames: async () => ["daily.md", "meeting.md"],
      readTemplate: async () => "",
    });
    const handle = mountTemplatePicker({ presentation: templates });
    expect(document.querySelector("[data-palette]")).toBeNull();

    templates.picker.setState({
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

    templates.picker.getState().close();
    await Promise.resolve();
    await Promise.resolve();
    expect(document.querySelector("[data-palette]")).toBeNull();
    handle.destroy();
  });
});
