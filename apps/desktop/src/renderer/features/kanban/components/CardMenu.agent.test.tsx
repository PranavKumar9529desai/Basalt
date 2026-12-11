/**
 * Agent snapshot seam for the lifted card menu: the trigger is labelled per
 * card and Delete is refused without approval and runs with it.
 */
import { DndContext } from "@dnd-kit/core";
import { render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAgent } from "@workspace/ui/components/ui/agent";
import type { Card as CardModel } from "../types";
import { Card } from "./Card";
import { CardMenu, type CardMenuTarget } from "./CardMenu";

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

afterEach(() => {
  approved = true;
});

function Harness({ onDelete }: { onDelete: () => void }) {
  const [target, setTarget] = useState<CardMenuTarget | null>(null);
  return (
    <DndContext>
      <Card
        id="card-0"
        card={card}
        onToggle={vi.fn()}
        onRename={vi.fn()}
        onOpenMenu={(anchor) =>
          setTarget({
            cardId: "card-0",
            laneIndex: 0,
            entryIndex: 0,
            anchor,
            cardTitle: "Plan trip",
          })
        }
      />
      <CardMenu
        target={target}
        onClose={() => setTarget(null)}
        onArchive={vi.fn()}
        onDelete={onDelete}
      />
    </DndContext>
  );
}

describe("CardMenu agent snapshot", () => {
  it("labels the trigger per card and gates Delete behind approval", async () => {
    const onDelete = vi.fn();
    render(<Harness onDelete={onDelete} />);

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
