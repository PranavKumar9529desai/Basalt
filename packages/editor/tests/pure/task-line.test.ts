/** TS mirror conformance with the Rust task grammar (ADR-040). */
import { describe, expect, it } from "vitest";
import { buildTaskLine } from "../../src/lib/task-line";
import { parseTaskSignifiers } from "../../src/input/task-signifiers";

describe("parseTaskSignifiers id/depends-on/on-completion", () => {
  it("parses glued id, repeated depends-on, and on-completion", () => {
    const parsed = parseTaskSignifiers(
      "- [ ] Ship 🔺 📅2024-02-01 🆔ship-1 ⛔a-1 ⛔b-2 🏁delete #release",
    );
    expect(parsed?.id).toBe("ship-1");
    expect(parsed?.dependsOn).toEqual(["a-1", "b-2"]);
    expect(parsed?.onCompletion).toBe("delete");
    expect(parsed?.priority).toBe("highest");
    expect(parsed?.due).toBe("2024-02-01");
  });

  it("accepts separated value forms and is first-wins for id/on-completion", () => {
    const parsed = parseTaskSignifiers(
      "- [ ] Ship 🆔 first 🏁 keep 🆔second 🏁delete",
    );
    expect(parsed?.id).toBe("first");
    expect(parsed?.onCompletion).toBe("keep");
  });

  it("defaults dependsOn to an empty list when absent", () => {
    const parsed = parseTaskSignifiers("- [ ] Plain task");
    expect(parsed?.dependsOn).toEqual([]);
    expect(parsed?.id).toBeUndefined();
    expect(parsed?.onCompletion).toBeUndefined();
  });
});

describe("buildTaskLine preserved signifiers", () => {
  it("emits id, depends-on, and on-completion in Rust canonical order", () => {
    const line = buildTaskLine({
      status: "done",
      description: "Ship v2",
      priority: "highest",
      due: "2024-02-01",
      recurrence: "every week",
      id: "ship-1",
      dependsOn: ["a-1"],
      onCompletion: "delete",
      tags: ["release", "ops"],
    });
    expect(line).toBe(
      "- [x] Ship v2 🔺 📅2024-02-01 🔁every week 🆔ship-1 ⛔a-1 🏁delete #release #ops",
    );
  });

  it("round-trips every preserved signifier through parse → build", () => {
    const parsed = parseTaskSignifiers(
      "- [/] WIP ⏫ ➕2024-01-01 📅2024-02-01 ⏳2024-01-25 🛫2024-01-20 ✅2024-03-01 🔁every week 🆔wip-1 ⛔a-1 🏁keep #ops",
    );
    expect(parsed).not.toBeNull();
    const line = buildTaskLine({
      status: parsed!.status,
      description: "WIP",
      priority: parsed!.priority === "none" ? undefined : parsed!.priority,
      created: parsed!.created,
      due: parsed!.due,
      scheduled: parsed!.scheduled,
      start: parsed!.start,
      done: parsed!.doneDate,
      recurrence: parsed!.recurrence,
      id: parsed!.id,
      dependsOn: parsed!.dependsOn,
      onCompletion: parsed!.onCompletion,
      tags: parsed!.tags,
    });
    expect(line).toBe(
      "- [/] WIP ⏫ ➕2024-01-01 📅2024-02-01 ⏳2024-01-25 🛫2024-01-20 ✅2024-03-01 🔁every week 🆔wip-1 ⛔a-1 🏁keep #ops",
    );
  });
});
