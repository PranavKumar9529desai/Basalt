import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SplitPane } from "./SplitPane";

afterEach(cleanup);

describe("SplitPane display shares", () => {
  it("renders a clamped display for a sub-minimum requested fraction without rewriting it", () => {
    const onResize = vi.fn();
    const { container } = render(
      <SplitPane
        orientation="horizontal"
        sizes={[Number.EPSILON, 1.4]}
        onResize={onResize}
      >
        <div data-child="first" />
        <div data-child="second" />
      </SplitPane>,
    );

    const children =
      container.querySelectorAll<HTMLElement>("[data-split-child]");
    expect(children).toHaveLength(2);
    const flexGrow = (index: number) =>
      Number.parseFloat(children[index].style.flex.split(" ")[0] ?? "");
    expect(flexGrow(0)).toBeCloseTo(10, 5);
    expect(flexGrow(1)).toBeCloseTo(90, 5);
    expect(onResize).not.toHaveBeenCalled();
  });
});
