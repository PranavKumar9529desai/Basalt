import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Progress, ProgressIndicator, ProgressTrack } from "./progress";

describe("Progress", () => {
  it("renders the convenience parts behind a labelled progressbar", () => {
    render(<Progress value={40} label="Indexing" />);
    const bar = screen.getByRole("progressbar", { name: "Indexing" });
    expect(bar.getAttribute("aria-valuenow")).toBe("40");
    expect(bar.getAttribute("aria-valuemin")).toBe("0");
    expect(bar.getAttribute("aria-valuemax")).toBe("100");
    expect(screen.getByText("40%")).toBeTruthy();
  });

  it("takes its accessible name from aria-label", () => {
    render(<Progress value={10} aria-label="Vault indexing" />);
    expect(
      screen.getByRole("progressbar", { name: "Vault indexing" }),
    ).toBeTruthy();
  });

  it("formats the value inside a min/max window as a percentage", () => {
    render(<Progress value={5} min={0} max={10} aria-label="Window" />);
    const bar = screen.getByRole("progressbar", { name: "Window" });
    expect(bar.getAttribute("aria-valuenow")).toBe("5");
    expect(bar.getAttribute("aria-valuetext")).toBe("50%");
    expect(bar.getAttribute("data-progressing")).toBe("");
  });

  it("uses getValueLabel for the announced text", () => {
    render(
      <Progress
        value={3}
        max={12}
        aria-label="Files"
        getValueLabel={(value) => `${value} of 12 files`}
      />,
    );
    expect(
      screen.getByRole("progressbar", { name: "Files" }).getAttribute(
        "aria-valuetext",
      ),
    ).toBe("3 of 12 files");
  });

  it("clamps past the max and reports complete", () => {
    render(<Progress value={120} aria-label="Done" />);
    const bar = screen.getByRole("progressbar", { name: "Done" });
    expect(bar.getAttribute("aria-valuenow")).toBe("100");
    expect(bar.hasAttribute("data-complete")).toBe(true);
    expect(bar.hasAttribute("data-indeterminate")).toBe(false);
  });

  it("is indeterminate with no value and announces none", () => {
    render(<Progress value={null} aria-label="Waiting" />);
    const bar = screen.getByRole("progressbar", { name: "Waiting" });
    expect(bar.hasAttribute("aria-valuenow")).toBe(false);
    expect(bar.hasAttribute("data-indeterminate")).toBe(true);
  });

  it("hides the value text with showValue={false}", () => {
    render(<Progress value={40} label="Indexing" showValue={false} />);
    expect(screen.queryByText("40%")).toBeNull();
  });

  it("renders compound children instead of the convenience parts", () => {
    render(
      <Progress value={30} aria-label="Compound">
        <ProgressTrack>
          <ProgressIndicator />
        </ProgressTrack>
      </Progress>,
    );
    expect(
      screen.getByRole("progressbar", { name: "Compound" }).getAttribute(
        "aria-valuenow",
      ),
    ).toBe("30");
    expect(screen.queryByText("30%")).toBeNull();
  });
});
