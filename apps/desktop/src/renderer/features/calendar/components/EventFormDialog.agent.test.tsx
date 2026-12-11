/**
 * Agent snapshot seam for EventFormDialog deletion (spec §5.5): the
 * Delete button is findable by name, its snapshot confirm and DOM
 * data-agent-confirm are the exact sentence for the titled event, and
 * press is refused without approval and runs with it.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAgent } from "@workspace/ui/components/ui/agent";
import { EMPTY_DRAFT } from "../lib/engine";
import type { CalendarEvent } from "../types";
import { EventFormDialog } from "./EventFormDialog";

let approved = true;
const agent = createAgent({
  allow: (step) => (step.confirm ? approved : true),
});

const editingEvent: CalendarEvent = {
  uid: "evt-1",
  title: "Dentist",
  start: "2026-12-20T09:00:00",
  allDay: false,
};

function liveButton(label: string) {
  return agent
    .snapshot()
    .find((item) => item.label === label && !item.offPage);
}

afterEach(() => {
  cleanup();
  approved = true;
});

describe("EventFormDialog agent snapshot", () => {
  it("gates Delete with the exact event sentence, refusing then approving", async () => {
    const onDelete = vi.fn();
    render(
      <EventFormDialog
        dialog={{ mode: "edit", uid: "evt-1" }}
        editingEvent={editingEvent}
        form={{ ...EMPTY_DRAFT, title: "Dentist", date: "2026-12-20T09:00", endDate: "2026-12-20T10:00" }}
        setForm={vi.fn()}
        onSubmit={vi.fn()}
        onDelete={onDelete}
        onToggleDone={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    const titleInput = agent
      .snapshot()
      .find((item) => item.label === "Title" && !item.offPage);
    expect(titleInput).toBeTruthy();
    expect(titleInput!.value).toBe("Dentist");
    expect(liveButton("Save")).toBeTruthy();

    const del = liveButton("Delete");
    expect(del).toBeTruthy();
    expect(del!.confirm).toBe('Deletes the event "Dentist"');
    expect(
      screen.getByRole("button", { name: "Delete" }).getAttribute("data-agent-confirm"),
    ).toBe('Deletes the event "Dentist"');

    approved = false;
    const refused = await agent.act({
      steps: [{ ref: del!.ref, action: "press" }],
    });
    expect(refused.ok).toBe(false);
    expect(refused.error?.message).toContain('Deletes the event "Dentist"');
    expect(onDelete).not.toHaveBeenCalled();

    approved = true;
    const confirmed = await agent.act({
      steps: [{ ref: del!.ref, action: "press" }],
    });
    expect(confirmed.ok).toBe(true);
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it("falls back to Untitled event in the gate when the title is blank", () => {
    render(
      <EventFormDialog
        dialog={{ mode: "edit", uid: "evt-1" }}
        editingEvent={editingEvent}
        form={{ ...EMPTY_DRAFT, title: "  " }}
        setForm={vi.fn()}
        onSubmit={vi.fn()}
        onDelete={vi.fn()}
        onToggleDone={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    const del = liveButton("Delete");
    expect(del).toBeTruthy();
    expect(del!.confirm).toBe('Deletes the event "Untitled event"');
    expect(
      screen.getByRole("button", { name: "Delete" }).getAttribute("data-agent-confirm"),
    ).toBe('Deletes the event "Untitled event"');
  });
});
