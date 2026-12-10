import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SettingItem } from "../layout/SettingItem";
import { SettingInput } from "./SettingInput";

describe("SettingInput accessible name", () => {
  it("takes its name from the enclosing SettingItem label", () => {
    render(
      <SettingItem name="Daily notes folder">
        <SettingInput value="inbox" onValueChange={vi.fn()} />
      </SettingItem>,
    );
    expect(
      screen.getByLabelText<HTMLInputElement>("Daily notes folder").value,
    ).toBe("inbox");
  });

  it("accepts an explicit aria-label outside a SettingItem", () => {
    render(
      <SettingInput
        value="x"
        onValueChange={vi.fn()}
        aria-label="Attachment path template"
      />,
    );
    expect(screen.getByLabelText("Attachment path template")).toBeTruthy();
  });
});
