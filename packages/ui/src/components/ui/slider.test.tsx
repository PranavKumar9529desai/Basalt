import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { Slider } from "./slider";

Element.prototype.scrollIntoView = () => undefined;

function SingleSlider() {
  const [value, setValue] = useState<number[]>([50]);
  return (
    <>
      <Slider.Root value={value} onValueChange={setValue} min={0} max={100}>
        <Slider.Control>
          <Slider.Track>
            <Slider.Indicator />
            <Slider.Thumb aria-label="Volume" />
          </Slider.Track>
        </Slider.Control>
      </Slider.Root>
      <output>{value.join(",")}</output>
    </>
  );
}

function RangeSlider() {
  const [value, setValue] = useState<number[]>([25, 75]);
  return (
    <>
      <Slider.Root value={value} onValueChange={setValue} min={0} max={100}>
        <Slider.Control>
          <Slider.Track>
            <Slider.Indicator />
            <Slider.Thumb index={0} aria-label="Minimum price" />
            <Slider.Thumb index={1} aria-label="Maximum price" />
          </Slider.Track>
        </Slider.Control>
      </Slider.Root>
      <output>{value.join(",")}</output>
    </>
  );
}

function keyOn(slider: HTMLElement, key: string) {
  slider.focus();
  fireEvent.keyDown(slider, { key });
}

describe("Slider", () => {
  it("moves a single thumb by step and to the bounds, with one tab stop", () => {
    const { container } = render(<SingleSlider />);
    const sliders = screen.getAllByRole("slider");
    expect(sliders).toHaveLength(1);
    expect(container.querySelectorAll('[data-slot="slider-thumb"]')).toHaveLength(1);
    expect(screen.getByText("50")).toBeTruthy();

    const thumb = screen.getByRole("slider", { name: "Volume" });
    keyOn(thumb, "ArrowRight");
    expect(screen.getByText("51")).toBeTruthy();
    keyOn(thumb, "ArrowLeft");
    expect(screen.getByText("50")).toBeTruthy();
    keyOn(thumb, "End");
    expect(screen.getByText("100")).toBeTruthy();
    keyOn(thumb, "Home");
    expect(screen.getByText("0")).toBeTruthy();
  });

  it("moves each range thumb independently as an array value", () => {
    render(<RangeSlider />);
    expect(screen.getAllByRole("slider")).toHaveLength(2);
    expect(screen.getByText("25,75")).toBeTruthy();

    const minimum = screen.getByRole("slider", { name: "Minimum price" });
    const maximum = screen.getByRole("slider", { name: "Maximum price" });
    keyOn(minimum, "ArrowRight");
    expect(screen.getByText("26,75")).toBeTruthy();
    keyOn(maximum, "ArrowLeft");
    expect(screen.getByText("26,74")).toBeTruthy();
    keyOn(minimum, "Home");
    expect(screen.getByText("0,74")).toBeTruthy();
    keyOn(maximum, "End");
    expect(screen.getByText("0,100")).toBeTruthy();
  });
});
