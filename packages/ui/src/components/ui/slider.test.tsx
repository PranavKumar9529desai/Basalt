import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Slider, createSliderController } from "./slider";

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
  it("forwards which thumb moved in the change details", () => {
    const onValueChange = vi.fn();
    render(
      <Slider.Root
        defaultValue={[25, 75]}
        min={0}
        max={100}
        onValueChange={onValueChange}
      >
        <Slider.Control>
          <Slider.Track>
            <Slider.Indicator />
            <Slider.Thumb index={0} aria-label="Minimum price" />
            <Slider.Thumb index={1} aria-label="Maximum price" />
          </Slider.Track>
        </Slider.Control>
      </Slider.Root>,
    );
    keyOn(screen.getByRole("slider", { name: "Maximum price" }), "ArrowLeft");
    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(onValueChange.mock.calls[0]?.[0]).toEqual([25, 74]);
    const details = onValueChange.mock.calls[0]?.[1] as {
      reason: string;
      thumb: number | null;
      cancel: unknown;
    };
    expect(details.reason).toBe("step-key");
    expect(details.thumb).toBe(1);
    expect(typeof details.cancel).toBe("function");
  });

  it("keeps the value when details.cancel() stops a step", () => {
    render(
      <Slider.Root
        defaultValue={[50]}
        min={0}
        max={100}
        onValueChange={(_value, details) => details.cancel()}
      >
        <Slider.Control>
          <Slider.Track>
            <Slider.Indicator />
            <Slider.Thumb aria-label="Volume" />
          </Slider.Track>
        </Slider.Control>
      </Slider.Root>,
    );
    const thumb = screen.getByRole("slider", { name: "Volume" });
    keyOn(thumb, "ArrowRight");
    expect((thumb as HTMLInputElement).value).toBe("50");
  });

  it("clamps keyboard steps at the bounds", () => {
    render(
      <Slider.Root defaultValue={[100]} min={0} max={100} step={10}>
        <Slider.Control>
          <Slider.Track>
            <Slider.Indicator />
            <Slider.Thumb aria-label="Volume" />
          </Slider.Track>
        </Slider.Control>
      </Slider.Root>,
    );
    const thumb = screen.getByRole("slider", { name: "Volume" });
    keyOn(thumb, "ArrowRight");
    expect((thumb as HTMLInputElement).value).toBe("100");
    keyOn(thumb, "ArrowLeft");
    expect((thumb as HTMLInputElement).value).toBe("90");
  });

  it("drives thumbs through a vendor controller", () => {
    const controller = createSliderController();
    render(
      <Slider.Root defaultValue={[50]} min={0} max={100} controller={controller}>
        <Slider.Control>
          <Slider.Track>
            <Slider.Indicator />
            <Slider.Thumb aria-label="Volume" />
          </Slider.Track>
        </Slider.Control>
      </Slider.Root>,
    );
    const thumb = screen.getByRole("slider", { name: "Volume" });
    expect(controller.getValue()).toBe(50);
    let result = false;
    act(() => {
      result = controller.setValue(80);
    });
    expect(result).toBe(true);
    expect((thumb as HTMLInputElement).value).toBe("80");
    act(() => {
      controller.focus();
    });
    expect(document.activeElement).toBe(thumb);
  });

  it("renders the standard parts and names the thumb in convenience form", () => {
    const { container } = render(
      <Slider.Root defaultValue={[40]} min={0} max={100} thumbLabel="Volume" />,
    );
    for (const slot of [
      "slider-control",
      "slider-track",
      "slider-indicator",
      "slider-thumb",
    ]) {
      expect(container.querySelector('[data-slot="' + slot + '"]')).toBeTruthy();
    }
    expect(screen.getByRole("slider", { name: "Volume" })).toBeTruthy();
  });

  it("renders a caller element for the thumb via render", () => {
    render(
      <Slider.Root defaultValue={[50]} min={0} max={100}>
        <Slider.Control>
          <Slider.Track>
            <Slider.Indicator />
            <Slider.Thumb
              aria-label="Volume"
              render={<div data-testid="thumb-custom" />}
            />
          </Slider.Track>
        </Slider.Control>
      </Slider.Root>,
    );
    const thumb = screen.getByTestId("thumb-custom");
    expect(thumb.getAttribute("data-slot")).toBe("slider-thumb");
    expect(thumb.className).toContain("bg-[var(--sat-control-thumb-bg)]");
    expect(
      (screen.getByRole("slider", { name: "Volume" }) as HTMLInputElement)
        .value,
    ).toBe("50");
  });
});
