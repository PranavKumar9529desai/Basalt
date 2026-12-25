// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { mountConflictBanner } from "./ConflictBanner";

afterEach(() => {
  document.body.replaceChildren();
});

describe("ConflictBanner (imperative)", () => {
  it("renders all three conflict actions as accessible buttons and invokes their handlers", () => {
    const actions: string[] = [];

    const banner = mountConflictBanner({
      onKeepMine: () => actions.push("keep"),
      onSaveConflictCopy: () => actions.push("copy"),
      onDiscard: () => actions.push("discard"),
    });
    document.body.append(banner.element);

    expect(banner.element.getAttribute("role")).toBe("alert");
    expect(banner.element.textContent).toContain("File changed externally");

    const buttons = Array.from(banner.element.querySelectorAll("button"));
    const byLabel = (label: string) => {
      const btn = buttons.find((el) => el.textContent === label);
      if (!btn) throw new Error(`Missing button: ${label}`);
      return btn;
    };

    byLabel("Keep mine").click();
    byLabel("Save conflict copy").click();
    byLabel("Discard").click();

    expect(actions).toEqual(["keep", "copy", "discard"]);

    banner.destroy();
    expect(banner.element.isConnected).toBe(false);
  });
});
