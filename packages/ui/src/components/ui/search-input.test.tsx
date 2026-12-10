import { render, screen } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it } from "vitest";
import { SearchInput } from "./search-input";

describe("SearchInput ref forwarding (Phase 0 probe)", () => {
  it("forwards a ref to the inner input element", () => {
    const ref = createRef<HTMLInputElement>();
    render(<SearchInput ref={ref} aria-label="Probe search" placeholder="Search..." />);
    const input = screen.getByLabelText("Probe search");
    expect(ref.current).not.toBeNull();
    expect(ref.current).toBe(input);
  });
});
