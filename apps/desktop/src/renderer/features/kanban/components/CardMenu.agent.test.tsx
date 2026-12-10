/**
 * Agent snapshot seam for CardMenu naming + confirm gating: the trigger is
 * labelled per card, Delete is refused without approval and runs with it.
 */
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAgent } from "@workspace/ui/components/ui/agent";
import { CardMenu } from "./CardMenu";

let approved = true;
const agent = createAgent({ allow: () => approved });

afterEach(() => {
  approved = true;
});

describe("CardMenu agent snapshot", () => {
  it("labels the trigger per card and gates Delete behind approval", async () => {
    const onDelete = vi.fn();
    render(
      <CardMenu
        onArchive={vi.fn()}
        onDelete={onDelete}
        cardTitle="Plan trip"
      />,
    );

    const trigger = agent
      .snapshot()
      .find(
        (item) =>
          item.component === "button" &&
          item.label === 'Card actions for "Plan trip"' &&
          !item.offPage,
      );
    expect(trigger).toBeTruthy();

    const opened = await agent.act({
      steps: [{ ref: trigger!.ref, action: "press" }],
    });
    expect(opened.ok).toBe(true);
    const menu = agent
      .snapshot()
      .find((item) => item.component === "menu" && !item.offPage);
    expect(menu).toBeTruthy();
    expect(menu!.buttons).toContain("Delete");
    expect(
      screen
        .getByRole("menuitem", { name: "Delete", hidden: true })
        .getAttribute("data-agent-confirm"),
    ).toBe('Deletes the card "Plan trip" permanently');

    approved = false;
    const refused = await agent.act({
      steps: [{ ref: menu!.ref, action: "press", args: ["Delete"] }],
    });
    expect(refused.ok).toBe(false);
    expect(refused.error?.message).toContain(
      'Deletes the card "Plan trip" permanently',
    );
    expect(onDelete).not.toHaveBeenCalled();

    approved = true;
    const confirmed = await agent.act({
      steps: [{ ref: menu!.ref, action: "press", args: ["Delete"] }],
    });
    expect(confirmed.ok).toBe(true);
    expect(onDelete).toHaveBeenCalledTimes(1);
  });
});
