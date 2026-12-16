/**
 * Agent snapshot seam for ToolbarIconButton (spec §5.5): the accessible
 * name stays stable across a pressed flip, aria-pressed is asserted at
 * the DOM seam, and press round-trips through the agent.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ToolbarIconButton } from "./toolbar-icon-button";
import { createAgent } from "./ui/agent";

HTMLElement.prototype.showPopover = function () {};
HTMLElement.prototype.hidePopover = function () {};
Element.prototype.getAnimations = () => [];
Element.prototype.checkVisibility = () => true;

const agent = createAgent({ allow: () => true });

function liveButton(label: string) {
  return agent
    .snapshot()
    .find((item) => item.label === label && !item.offPage);
}

function ToggleHarness({ onToggle }: { onToggle: () => void }) {
  const [pressed, setPressed] = useState(false);
  return (
    <ToolbarIconButton
      label="Toggle filter view"
      icon={<span>filter-icon</span>}
      pressed={pressed}
      onClick={() => {
        setPressed((current) => !current);
        onToggle();
      }}
    />
  );
}

afterEach(() => {
  cleanup();
});

describe("ToolbarIconButton agent snapshot", () => {
  it("keeps the snapshot label stable across a pressed flip", async () => {
    const onToggle = vi.fn();
    render(<ToggleHarness onToggle={onToggle} />);

    const entry = liveButton("Toggle filter view");
    expect(entry).toBeTruthy();
    expect(entry!.actions).toContain("press");
    expect(
      screen.getByRole("button", { name: "Toggle filter view" }).getAttribute("aria-pressed"),
    ).toBe("false");

    const turnedOn = await agent.act({
      steps: [{ ref: entry!.ref, action: "press" }],
    });
    expect(turnedOn.ok).toBe(true);
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(liveButton("Toggle filter view")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Toggle filter view" }).getAttribute("aria-pressed"),
    ).toBe("true");

    const again = liveButton("Toggle filter view")!;
    const turnedOff = await agent.act({
      steps: [{ ref: again.ref, action: "press" }],
    });
    expect(turnedOff.ok).toBe(true);
    expect(onToggle).toHaveBeenCalledTimes(2);
    expect(liveButton("Toggle filter view")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Toggle filter view" }).getAttribute("aria-pressed"),
    ).toBe("false");
  });

  it("exposes ariaLabel as the snapshot name when it differs from the tooltip label", () => {
    render(
      <ToolbarIconButton
        label="/vaults/my"
        ariaLabel="Switch vault (my)"
        icon={<span>selector-icon</span>}
        pressed
      />,
    );

    expect(liveButton("Switch vault (my)")).toBeTruthy();
    expect(liveButton("/vaults/my")).toBeUndefined();
    expect(
      screen.getByRole("button", { name: "Switch vault (my)" }).getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("renders no aria-pressed without pressed, and stays findable and pressable", async () => {
    const onClick = vi.fn();
    render(
      <ToolbarIconButton label="New note" icon={<span>plus-icon</span>} onClick={onClick} />,
    );

    const entry = liveButton("New note");
    expect(entry).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "New note" }).hasAttribute("aria-pressed"),
    ).toBe(false);

    const pressedResult = await agent.act({
      steps: [{ ref: entry!.ref, action: "press" }],
    });
    expect(pressedResult.ok).toBe(true);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
