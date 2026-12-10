import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SettingsSearch } from "./SettingsSearch";

describe("SettingsSearch", () => {
  it("names the search input for assistive technology and agents", () => {
    render(<SettingsSearch value="" onChange={vi.fn()} />);
    expect(screen.getByLabelText("Search settings")).toBeTruthy();
  });
});
