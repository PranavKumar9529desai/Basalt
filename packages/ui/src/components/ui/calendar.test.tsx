import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Calendar, type CalendarValue } from "./calendar";

Element.prototype.getAnimations = () => [];
Element.prototype.scrollIntoView = () => undefined;

function dayCell(container: HTMLElement, isoDate: string): HTMLElement {
  const cell = container.querySelector<HTMLElement>(
    `[data-value="${isoDate}"]`,
  );
  if (!cell) throw new Error(`no day cell for ${isoDate}`);
  return cell;
}

function ControlledSingle() {
  const [value, setValue] = useState<CalendarValue>(null);
  return (
    <>
      <Calendar
        value={value}
        onValueChange={setValue}
        defaultMonth="2026-12"
        today="2026-12-03"
        weekStartsOn={1}
      />
      <output>{value === null ? "none" : String(value)}</output>
    </>
  );
}

describe("Calendar", () => {
  it("renders the month with today marked and outside days shown", () => {
    const { container } = render(
      <Calendar defaultMonth="2026-12" today="2026-12-03" weekStartsOn={1} />,
    );
    expect(screen.getByText(/December 2026/)).toBeTruthy();
    const today = dayCell(container, "2026-12-03");
    expect(today.hasAttribute("data-today")).toBe(true);
    expect(today.textContent).toContain("3");
    // Monday-first December 2026 opens on Monday 2026-11-30.
    expect(dayCell(container, "2026-11-30").hasAttribute("data-outside")).toBe(
      true,
    );
    expect(dayCell(container, "2026-12-25").textContent).toContain("25");
  });

  it("marks the controlled value's day as selected", () => {
    const { container } = render(
      <Calendar
        value="2026-12-10"
        defaultMonth="2026-12"
        today="2026-12-03"
        weekStartsOn={1}
      />,
    );
    expect(dayCell(container, "2026-12-10").hasAttribute("data-selected")).toBe(
      true,
    );
    expect(dayCell(container, "2026-12-11").hasAttribute("data-selected")).toBe(
      false,
    );
  });

  it("moves focus with arrow keys and selects with Enter as an ISO string", () => {
    const { container } = render(<ControlledSingle />);
    const day = dayCell(container, "2026-12-03");
    day.focus();
    expect(document.activeElement).toBe(day);

    fireEvent.keyDown(day, { key: "ArrowRight" });
    const next = dayCell(container, "2026-12-04");
    expect(document.activeElement).toBe(next);

    fireEvent.keyDown(next, { key: "Enter" });
    expect(screen.getByText("2026-12-04")).toBeTruthy();
    expect(next.hasAttribute("data-selected")).toBe(true);
  });

  it("selects on pointer press and changes month with Next", () => {
    const onValueChange = vi.fn();
    const onMonthChange = vi.fn();
    const { container } = render(
      <Calendar
        defaultMonth="2026-12"
        today="2026-12-03"
        weekStartsOn={1}
        onValueChange={onValueChange}
        onMonthChange={onMonthChange}
      />,
    );
    fireEvent.click(dayCell(container, "2026-12-05"));
    expect(onValueChange).toHaveBeenCalledWith(
      "2026-12-05",
      expect.objectContaining({ reason: "item-press" }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(screen.getByText(/January 2027/)).toBeTruthy();
    expect(onMonthChange).toHaveBeenCalledWith(
      "2027-01",
      expect.objectContaining({ reason: "next-press" }),
    );
  });

  it("range mode reports [start, end] once both ends are picked", () => {
    const onValueChange = vi.fn();
    const { container } = render(
      <Calendar
        mode="range"
        defaultMonth="2026-12"
        today="2026-12-03"
        weekStartsOn={1}
        onValueChange={onValueChange}
      />,
    );
    fireEvent.click(dayCell(container, "2026-12-03"));
    expect(onValueChange).not.toHaveBeenCalled();
    fireEvent.click(dayCell(container, "2026-12-06"));
    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(onValueChange).toHaveBeenCalledWith(
      ["2026-12-03", "2026-12-06"],
      expect.objectContaining({ reason: "item-press" }),
    );
  });

  it("Monday-start week select reports the ISO week start and number", () => {
    const onWeekSelect = vi.fn();
    render(
      <Calendar
        defaultMonth="2026-12"
        today="2026-12-03"
        weekStartsOn={1}
        showWeekNumbers
        onWeekSelect={onWeekSelect}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Open weekly note (W49)" }),
    );
    expect(onWeekSelect).toHaveBeenCalledWith("2026-11-30", 49);
    const tips = screen
      .getAllByRole("tooltip", { hidden: true })
      .map((el) => el.textContent ?? "");
    expect(tips).toContain("Open weekly note (W49)");
  });

  it("Sunday-start week select reports its row start with the ISO week number", () => {
    const onWeekSelect = vi.fn();
    render(
      <Calendar
        defaultMonth="2026-12"
        today="2026-12-03"
        weekStartsOn={0}
        showWeekNumbers
        onWeekSelect={onWeekSelect}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Open weekly note (W48)" }),
    );
    expect(onWeekSelect).toHaveBeenCalledWith("2026-11-29", 48);
  });

  it("renderDayContent lands under the day number for matching days only", () => {
    const { container } = render(
      <Calendar
        defaultMonth="2026-12"
        today="2026-12-03"
        weekStartsOn={1}
        renderDayContent={(day) =>
          day.date === "2026-12-03" ? <span>★</span> : null
        }
      />,
    );
    expect(dayCell(container, "2026-12-03").textContent).toContain("★");
    expect(dayCell(container, "2026-12-04").textContent).not.toContain("★");
  });

  it("multiple mode reports a sorted array of ISO dates", () => {
    const onValueChange = vi.fn();
    const { container } = render(
      <Calendar
        mode="multiple"
        defaultMonth="2026-12"
        today="2026-12-03"
        weekStartsOn={1}
        onValueChange={onValueChange}
      />,
    );
    fireEvent.click(dayCell(container, "2026-12-10"));
    fireEvent.click(dayCell(container, "2026-12-03"));
    expect(onValueChange).toHaveBeenLastCalledWith(
      ["2026-12-03", "2026-12-10"],
      expect.objectContaining({ reason: "item-press" }),
    );
  });
});
