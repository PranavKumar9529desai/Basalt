/**
 * Agent snapshot seam for ConfirmDialog gating (spec §5.5): a destructive
 * confirm is gated with the description as its confirm sentence, press
 * is refused without approval and runs with it; the default variant is
 * ungated; an explicit confirmText overrides the description. The gate
 * sentence is asserted at the DOM seam (data-agent-confirm) and in the
 * refusal the agent receives. Written against the public rendered
 * contract (dialog title/buttons by name, data-agent-confirm) via a
 * target finder that accepts either a standalone button entry or a
 * dialog entry carrying its buttons, so it survives the component's
 * internal rebuilds.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAgent, type AgentComponent } from "../ui/agent";
import { ConfirmDialog } from "./ConfirmDialog";

let approved = true;
const agent = createAgent({
  allow: (step) => (step.confirm ? approved : true),
});

interface PressTarget {
  entry: AgentComponent;
  args?: string[];
}

function pressTarget(buttonLabel: string): PressTarget {
  const entries = agent.snapshot().filter((item) => !item.offPage);
  const standalone = entries.find(
    (item) => item.component === "button" && item.label === buttonLabel,
  );
  if (standalone) return { entry: standalone };
  const container = entries.find((item) => item.buttons?.includes(buttonLabel));
  expect(container, `dialog entry carrying "${buttonLabel}"`).toBeTruthy();
  return { entry: container!, args: [buttonLabel] };
}

function dialogEntry(title: string): AgentComponent {
  const entry = agent
    .snapshot()
    .filter((item) => !item.offPage)
    .find((item) => item.label === title);
  expect(entry, `dialog entry "${title}"`).toBeTruthy();
  return entry!;
}

function press(buttonLabel: string) {
  const target = pressTarget(buttonLabel);
  return agent.act({
    steps: [
      target.args
        ? { ref: target.entry.ref, action: "press", args: target.args }
        : { ref: target.entry.ref, action: "press" },
    ],
  });
}

afterEach(() => {
  cleanup();
  approved = true;
});

describe("ConfirmDialog agent snapshot", () => {
  it("gates a destructive confirm with the description and refuses then approves", async () => {
    const onConfirm = vi.fn();
    render(
      <ConfirmDialog
        open
        onOpenChange={vi.fn()}
        title="Delete thing?"
        description="Deletes the thing everywhere"
        variant="destructive"
        confirmLabel="Delete"
        onConfirm={onConfirm}
      />,
    );

    const dialog = dialogEntry("Delete thing?");
    expect(dialog.label).toBe("Delete thing?");
    expect(dialog.text).toContain("Deletes the thing everywhere");
    expect(dialog.buttons).toContain("Cancel");
    expect(dialog.buttons).toContain("Delete");
    expect(
      screen.getByRole("button", { name: "Delete" }).getAttribute("data-agent-confirm"),
    ).toBe("Deletes the thing everywhere");

    approved = false;
    const refused = await press("Delete");
    expect(refused.ok).toBe(false);
    expect(refused.error?.message).toContain("Deletes the thing everywhere");
    expect(onConfirm).not.toHaveBeenCalled();

    approved = true;
    const confirmed = await press("Delete");
    expect(confirmed.ok).toBe(true);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("leaves the default-variant confirm ungated", async () => {
    const onConfirm = vi.fn();
    render(
      <ConfirmDialog
        open
        onOpenChange={vi.fn()}
        title="Proceed?"
        description="Proceeds with the thing"
        onConfirm={onConfirm}
      />,
    );

    const dialog = dialogEntry("Proceed?");
    expect(dialog.buttons).toContain("Confirm");
    const button = screen.getByRole("button", { name: "Confirm" });
    expect(button.hasAttribute("data-agent-confirm")).toBe(false);

    approved = false;
    const pressed = await press("Confirm");
    expect(pressed.ok).toBe(true);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("lets confirmText override the description for a destructive confirm", async () => {
    const onConfirm = vi.fn();
    render(
      <ConfirmDialog
        open
        onOpenChange={vi.fn()}
        title="Merge tags?"
        description="Merges the tags everywhere"
        variant="destructive"
        confirmLabel="Merge"
        confirmText="Merges #a into #b"
        onConfirm={onConfirm}
      />,
    );

    expect(dialogEntry("Merge tags?").buttons).toContain("Merge");
    expect(
      screen.getByRole("button", { name: "Merge" }).getAttribute("data-agent-confirm"),
    ).toBe("Merges #a into #b");

    approved = false;
    const refused = await press("Merge");
    expect(refused.ok).toBe(false);
    expect(refused.error?.message).toContain("Merges #a into #b");
    expect(onConfirm).not.toHaveBeenCalled();

    approved = true;
    const confirmed = await press("Merge");
    expect(confirmed.ok).toBe(true);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("gates a default-variant confirm when confirmText is given", async () => {
    const onConfirm = vi.fn();
    render(
      <ConfirmDialog
        open
        onOpenChange={vi.fn()}
        title="Rename tag?"
        description="Rewrites every note carrying the tag"
        confirmText="Rewrites every note carrying #a to #b"
        onConfirm={onConfirm}
      />,
    );

    expect(
      screen.getByRole("button", { name: "Confirm" }).getAttribute("data-agent-confirm"),
    ).toBe("Rewrites every note carrying #a to #b");

    approved = false;
    const refused = await press("Confirm");
    expect(refused.ok).toBe(false);
    expect(refused.error?.message).toContain("Rewrites every note carrying #a to #b");
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
