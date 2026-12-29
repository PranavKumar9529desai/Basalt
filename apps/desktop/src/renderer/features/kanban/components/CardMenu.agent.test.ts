/**
 * Agent snapshot seam for the lifted card menu: the trigger is labelled per
 * card and Delete is refused without approval and runs with it.
 */
import { screen } from "@testing-library/dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAgent } from "@workspace/ui/components/ui/agent";
import type { Card as CardModel } from "../types";
import { mountNativeCard } from "./native/card";
import { mountNativeCardMenu } from "./native/cardMenu";

const card: CardModel = {
  prefix: "- [ ] ",
  check_char: " ",
  title_raw: "Plan trip",
  block_id: null,
  metadata: { date: null, time: null, tags: [] },
  lines: [],
};

let approved = true;
const agent = createAgent({ allow: () => approved });

const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
  approved = true;
  document.body.replaceChildren();
  document.body.replaceChildren();
});

describe("CardMenu agent snapshot", () => {
  it("labels the trigger per card and gates Delete behind approval", async () => {
    const onDelete = vi.fn();
    const menu = mountNativeCardMenu({
      onArchive: vi.fn(),
      onDelete,
    });
    cleanups.push(() => menu.destroy());
    const cardHandle = mountNativeCard({
      id: "card-0",
      card,
      onToggle: vi.fn(),
      onRename: vi.fn(),
      onOpenMenu: (anchor) =>
        menu.open({
          cardId: "card-0",
          laneIndex: 0,
          entryIndex: 0,
          anchor,
          cardTitle: "Plan trip",
        }),
    });
    document.body.appendChild(cardHandle.element);
    cleanups.push(() => cardHandle.destroy());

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
    const menuSnapshot = agent
      .snapshot()
      .find((item) => item.component === "menu" && !item.offPage);
    expect(menuSnapshot).toBeTruthy();
    expect(menuSnapshot!.buttons).toContain("Delete");
    expect(
      screen
        .getByRole("menuitem", { name: "Delete", hidden: true })
        .getAttribute("data-agent-confirm"),
    ).toBe('Deletes the card "Plan trip" permanently');

    approved = false;
    const refused = await agent.act({
      steps: [
        { ref: menuSnapshot!.ref, action: "press", args: ["Delete"] },
      ],
    });
    expect(refused.ok).toBe(false);
    expect(refused.error?.message).toContain(
      'Deletes the card "Plan trip" permanently',
    );
    expect(onDelete).not.toHaveBeenCalled();

    approved = true;
    const confirmed = await agent.act({
      steps: [
        { ref: menuSnapshot!.ref, action: "press", args: ["Delete"] },
      ],
    });
    expect(confirmed.ok).toBe(true);
    expect(onDelete).toHaveBeenCalledTimes(1);
  });
});
