// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  DocumentAuthority,
  type AppHub,
  type ViewMountContext,
  type WorkspaceLeafHandle,
} from "@workspace/app-api";
import { createEndpointTables } from "@workspace/platform";
import { createAgent } from "@workspace/ui/components/ui/agent";
import { DisposableStore } from "@workspace/utils/pure";
import type { CalendarModel } from "../types";
import { createEventCalendarView } from "./eventCalendarNative";
import { mountEventFormDialog } from "./eventFormDialog";
import { EMPTY_DRAFT } from "../lib/engine";

function sampleModel(): CalendarModel {
  return {
    frontmatter: "---\ncalendar-plugin: calendar\n---\n",
    events: [
      {
        uid: "ev-1",
        title: "Design sync",
        start: "2026-12-15T10:00:00",
        end: "2026-12-15T11:00:00",
        allDay: false,
        priority: 2,
        description: "Review calendar",
        location: "Room A",
        linked_note: "Notes/Design.md",
      },
      {
        uid: "ev-2",
        title: "Shipped item",
        start: "2026-12-14",
        allDay: true,
        status: "COMPLETED",
      },
    ],
    shell_lines: ["VERSION:2.0"],
    prefix: "\n",
    suffix: "",
  };
}

function createFakeContext(options: {
  path: string;
  docEpoch?: number;
  initialView?: string;
  initialDate?: string;
  read: (args: { path: string }) => Promise<{ model: CalendarModel; rev: string }>;
  save: (args: {
    path: string;
    model: CalendarModel;
    expected_rev: string | null;
    force: boolean;
  }) => Promise<string>;
}) {
  const authority = new DocumentAuthority();
  const disposables = new DisposableStore();
  const endpoints = createEndpointTables({
    send: async (command: string, args?: unknown) => {
      switch (command) {
        case "read_calendar_with_rev": {
          const loaded = await options.read(args as { path: string });
          return {
            ok: true,
            value: {
              metadata: { rev: loaded.rev },
              body: new TextEncoder().encode(JSON.stringify(loaded.model)),
            },
          };
        }
        default:
          return { ok: true, value: undefined };
      }
    },
    sendBinary: async () => ({ ok: true, value: new Uint8Array() }),
    sendBytes: async (
      command: string,
      args?: unknown,
      bytes?: Uint8Array,
    ) => {
      if (command === "save_calendar") {
        const payload = (args ?? {}) as {
          path: string;
          expected_rev: string | null;
          force: boolean;
        };
        const model = JSON.parse(
          new TextDecoder().decode(bytes ?? new Uint8Array()),
        ) as CalendarModel;
        return {
          ok: true,
          value: await options.save({
            path: payload.path,
            model,
            expected_rev: payload.expected_rev,
            force: payload.force,
          }),
        };
      }
      return { ok: true, value: undefined };
    },
    attachPort: () => {},
    shutdown: () => {},
    advanceGeneration: () => 0,
    adoptGeneration: () => {},
    snapshotGeneration: () => 0,
    pendingCount: 0,
    droppedFrames: 0,
  } as never);

  const leafEl = document.createElement("div");
  document.body.appendChild(leafEl);

  const leaf = {
    id: "leaf-native-cal",
    viewType: "calendar",
    state: {
      path: options.path,
      docEpoch: options.docEpoch ?? 1,
      view: options.initialView,
      activeDate: options.initialDate,
    },
    contentEl: leafEl,
    pinned: false,
    getViewState: () => undefined,
    setViewState: () => {},
    setTitle: () => {},
    focus: () => leafEl.focus(),
    dispose: () => {},
  } as unknown as WorkspaceLeafHandle;

  const ctx: ViewMountContext = {
    app: {
      endpoints,
      documentAuthority: authority,
    } as unknown as AppHub,
    leaf,
    disposables,
  };

  return {
    ctx,
    leafEl,
    authority,
    cleanup() {
      disposables.dispose();
      authority.dispose();
      leafEl.remove();
    },
  };
}

async function waitForCondition(predicate: () => boolean, timeoutMs = 1500) {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error("Timed out waiting for condition");
    }
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
}

function keydown(target: EventTarget, key: string, init: KeyboardEventInit = {}) {
  target.dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }),
  );
}

describe("native calendar BasaltView (@fullcalendar/core)", () => {
  const cleanups: Array<() => void> = [];

  beforeAll(() => {
    if (typeof Element.prototype.getAnimations !== "function") {
      Element.prototype.getAnimations = () => [];
    }
  });

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
    document.body.replaceChildren();
  });

  it("mounts natively with zero React or @fullcalendar/react imports", () => {
    const dir = path.dirname(new URL(import.meta.url).pathname);
    for (const filename of [
      "eventCalendarNative.ts",
      "eventCalendarMount.ts",
      "eventCalendarHeader.ts",
      "eventFormDialog.ts",
    ]) {
      const source = readFileSync(path.join(dir, filename), "utf8");
      expect(source).not.toMatch(/from\s+["']react["']/);
      expect(source).not.toMatch(/from\s+["']react-dom["']/);
      expect(source).not.toMatch(/from\s+["']@fullcalendar\/react["']/);
      expect(source).not.toMatch(/from\s+["']@workspace\/views\/react["']/);
    }
  });

  it("mounts via BasaltView lifecycle, switches day/week/month/list, handles shortcuts, saves via DocumentAuthority, and disposes cleanly", async () => {
    const read = vi.fn(async () => ({ model: sampleModel(), rev: "rev-1" }));
    const save = vi.fn<
      (args: {
        path: string;
        model: CalendarModel;
        expected_rev: string | null;
        force: boolean;
      }) => Promise<string>
    >(async () => "rev-2");
    const openNote = vi.fn(async () => null);
    const fixture = createFakeContext({
      path: "Calendars/Work.md",
      initialDate: "2026-12-15",
      read,
      save,
    });
    cleanups.push(() => fixture.cleanup());

    const view = createEventCalendarView({ openNote });
    view.mount(fixture.leafEl, fixture.ctx);

    await waitForCondition(() =>
      Boolean(fixture.leafEl.querySelector(".fc-daygrid")),
    );
    expect(fixture.leafEl.textContent).toContain("Design sync");
    expect(fixture.leafEl.textContent).toContain("Shipped item");
    expect(fixture.authority.has("Calendars/Work.md")).toBe(true);

    // Keyboard view switching: w -> week, d -> day, a -> list, m -> month
    const root = fixture.leafEl.querySelector(".event-calendar-leaf") as HTMLElement;
    keydown(root, "w");
    await waitForCondition(() =>
      Boolean(fixture.leafEl.querySelector(".fc-timeGridWeek-view")),
    );
    const viewState = view.getViewState?.() as { view: string } | undefined;
    expect(viewState?.view).toBe("timeGridWeek");

    keydown(root, "d");
    await waitForCondition(() =>
      Boolean(fixture.leafEl.querySelector(".fc-timeGridDay-view")),
    );
    keydown(root, "a");
    await waitForCondition(() =>
      Boolean(fixture.leafEl.querySelector(".fc-list")),
    );
    keydown(root, "m");
    await waitForCondition(() =>
      Boolean(fixture.leafEl.querySelector(".fc-dayGridMonth-view")),
    );

    // Navigation shortcuts
    const titleBefore =
      fixture.leafEl.querySelector(".event-calendar-title")?.textContent;
    keydown(root, "ArrowRight");
    await waitForCondition(
      () =>
        fixture.leafEl.querySelector(".event-calendar-title")?.textContent !==
        titleBefore,
    );
    keydown(root, "ArrowLeft");
    await waitForCondition(
      () =>
        fixture.leafEl.querySelector(".event-calendar-title")?.textContent ===
        titleBefore,
    );

    // Search shortcut `/` opens & focuses filter input; Escape clears & closes
    keydown(root, "/");
    const filterInput = fixture.leafEl.querySelector(
      'input[aria-label="Filter events"]',
    ) as HTMLInputElement;
    expect(filterInput).toBeTruthy();
    expect(document.activeElement).toBe(filterInput);
    filterInput.value = "Design";
    filterInput.dispatchEvent(new Event("input", { bubbles: true }));
    await waitForCondition(
      () => !(fixture.leafEl.textContent ?? "").includes("Shipped item"),
    );
    keydown(filterInput, "Escape");
    await waitForCondition(() =>
      (fixture.leafEl.textContent ?? "").includes("Shipped item"),
    );

    // Open event editor by clicking event, open linked note, and edit/save
    const eventEl = Array.from(fixture.leafEl.querySelectorAll(".fc-event")).find(
      (el) => el.textContent?.includes("Design sync"),
    ) as HTMLElement;
    expect(eventEl).toBeTruthy();
    eventEl.click();
    await waitForCondition(() =>
      Boolean(document.body.querySelector("[data-event-calendar-dialog]")),
    );

    const openBtn = Array.from(
      document.body.querySelectorAll("[data-event-calendar-dialog] button"),
    ).find((el) => el.textContent === "Open") as HTMLButtonElement;
    expect(openBtn).toBeTruthy();
    expect(openBtn.hidden).toBe(false);
    openBtn.click();
    expect(openNote).toHaveBeenCalledWith("Notes/Design.md");

    // Re-open via keyboard `n`, create event, and verify DocumentAuthority CAS save
    keydown(root, "n");
    await waitForCondition(() =>
      Boolean(document.body.querySelector("[data-event-calendar-dialog]")),
    );
    const titleInput = document.getElementById("event-title") as HTMLInputElement;
    titleInput.value = "Native event";
    titleInput.dispatchEvent(new Event("input", { bubbles: true }));
    const createBtn = Array.from(
      document.body.querySelectorAll("[data-event-calendar-dialog] button"),
    ).find((el) => el.textContent === "Create") as HTMLButtonElement;
    expect(createBtn.disabled).toBe(false);
    createBtn.click();

    await waitForCondition(() => save.mock.calls.length > 0);
    expect(save.mock.calls[0]?.[0]).toMatchObject({
      path: "Calendars/Work.md",
      expected_rev: "rev-1",
      force: false,
    });

    // Visibility hooks
    view.onHide?.();
    expect(root.dataset.viewVisible).toBe("false");
    view.onShow?.();
    expect(root.dataset.viewVisible).toBe("true");

    // Switching path resets transient state and releases old lease
    keydown(root, "n");
    await waitForCondition(() =>
      Boolean(document.body.querySelector("[data-event-calendar-dialog]")),
    );
    view.updateState?.({ path: "Calendars/Personal.md", docEpoch: 2 });
    await waitForCondition(
      () => !document.body.querySelector("[data-event-calendar-dialog]"),
    );
    await waitForCondition(() =>
      fixture.authority.has("Calendars/Personal.md"),
    );

    // Clean disposal removes DOM and releases leases
    view.dispose();
    await waitForCondition(() => fixture.authority.size === 0);
    expect(fixture.leafEl.querySelector(".event-calendar-leaf")).toBeNull();
  });

  it("exposes agent snapshot and approval gate for EventFormDialog Delete", async () => {
    let approved = true;
    const agent = createAgent({
      allow: (step) => (step.confirm ? approved : true),
    });
    const onDelete = vi.fn();
    let form = {
      ...EMPTY_DRAFT,
      title: "Dentist",
      date: "2026-12-20T09:00",
      endDate: "2026-12-20T10:00",
    };

    const handle = mountEventFormDialog(
      {
        dialog: { mode: "edit", uid: "evt-1" },
        editingEvent: {
          uid: "evt-1",
          title: "Dentist",
          start: "2026-12-20T09:00:00",
          allDay: false,
        },
        form,
      },
      {
        setForm: (updater) => {
          form = updater(form);
          handle.update({
            dialog: { mode: "edit", uid: "evt-1" },
            editingEvent: {
              uid: "evt-1",
              title: "Dentist",
              start: "2026-12-20T09:00:00",
              allDay: false,
            },
            form,
          });
        },
        onSubmit: vi.fn(),
        onDelete,
        onToggleDone: vi.fn(),
        onClose: vi.fn(),
      },
    );
    cleanups.push(() => handle.destroy());

    const live = (label: string) =>
      agent.snapshot().find((item) => item.label === label && !item.offPage);

    expect(live("Title")?.value).toBe("Dentist");
    expect(live("Save")).toBeTruthy();

    const del = live("Delete");
    expect(del?.confirm).toBe('Deletes the event "Dentist"');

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

    handle.update({
      dialog: { mode: "edit", uid: "evt-1" },
      editingEvent: {
        uid: "evt-1",
        title: "Dentist",
        start: "2026-12-20T09:00:00",
        allDay: false,
      },
      form: { ...form, title: "   " },
    });
    expect(live("Delete")?.confirm).toBe('Deletes the event "Untitled event"');
  });
});
