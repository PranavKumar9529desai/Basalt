/**
 * Agent snapshot seam for SettingInput debounce: pending debounced
 * commits fire after the idle delay, flush on blur, and flush on
 * unmount instead of being dropped.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAgent } from "@workspace/ui/components/ui/agent";
import { SettingInput } from "./SettingInput";

const agent = createAgent();

describe("SettingInput agent snapshot", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("flushes a pending debounced commit on unmount", () => {
    const onValueChange = vi.fn();
    const { unmount } = render(
      <SettingInput
        value="inbox"
        onValueChange={onValueChange}
        aria-label="Daily notes folder"
      />,
    );

    const entry = agent
      .snapshot()
      .find(
        (item) => item.label === "Daily notes folder" && !item.offPage,
      );
    expect(entry).toBeTruthy();
    expect(entry!.actions).toContain("setValue");

    const input = screen.getByLabelText<HTMLInputElement>(
      "Daily notes folder",
    );
    fireEvent.change(input, { target: { value: "archive" } });
    expect(onValueChange).not.toHaveBeenCalled();

    unmount();
    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(onValueChange).toHaveBeenCalledWith("archive");
  });

  it("commits after the debounce delay and does not re-commit on unmount", () => {
    const onValueChange = vi.fn();
    const { unmount } = render(
      <SettingInput
        value="inbox"
        onValueChange={onValueChange}
        aria-label="Daily notes folder"
      />,
    );
    const input = screen.getByLabelText<HTMLInputElement>(
      "Daily notes folder",
    );
    fireEvent.change(input, { target: { value: "archive" } });
    expect(onValueChange).not.toHaveBeenCalled();

    vi.advanceTimersByTime(300);
    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(onValueChange).toHaveBeenCalledWith("archive");

    unmount();
    expect(onValueChange).toHaveBeenCalledTimes(1);
  });

  it("blur flushes the pending commit immediately", () => {
    const onValueChange = vi.fn();
    render(
      <SettingInput
        value="inbox"
        onValueChange={onValueChange}
        aria-label="Daily notes folder"
      />,
    );
    const input = screen.getByLabelText<HTMLInputElement>(
      "Daily notes folder",
    );
    fireEvent.change(input, { target: { value: "archive" } });
    fireEvent.blur(input);

    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(onValueChange).toHaveBeenCalledWith("archive");
  });
});
