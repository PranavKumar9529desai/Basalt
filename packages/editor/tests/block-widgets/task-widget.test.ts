import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { QueryResult } from "../../src/block-widgets/query-types";
import { createEditorExtensions } from "../../src/editor";
import { taskQueryBlockSpec } from "../../src/block-widgets/task-query-widget";
import type { BlockSource, DataState } from "../../src/block-widgets/registry";
import { blockSource, blockUi } from "../_helpers/block-widget";
import { renderTaskQueryResult } from "../../src/block-widgets/task-query-html";
import { parseTaskQuery } from "../../src/block-widgets/task-query-parser";

const TASK_RESULT: QueryResult = {
  columns: [
    { name: "File", type: "link" },
    { name: "Description", type: "text" },
    { name: "Status", type: "text" },
    { name: "Priority", type: "text" },
    { name: "Due", type: "date" },
    { name: "Scheduled", type: "date" },
    { name: "Tags", type: "list" },
    { name: "Urgency", type: "number" },
    { name: "Path", type: "text" },
    { name: "Line", type: "number" },
    { name: "Start", type: "date" },
    { name: "Created", type: "date" },
    { name: "Recurrence", type: "text" },
  ],
  rows: [
    [
      { type: "link", name: "Plan", path: "docs/plan.md" },
      { type: "text", value: "Ship ADR-040" },
      { type: "text", value: "in_progress" },
      { type: "text", value: "high" },
      { type: "date", value: "2026-09-15" },
      { type: "date", value: "2026-09-10" },
      { type: "list", items: [{ type: "text", value: "work" }] },
      { type: "number", value: 8 },
      { type: "text", value: "docs/plan.md" },
      { type: "number", value: 3 },
      { type: "date", value: "2026-09-11" },
      { type: "date", value: "2026-09-01" },
      { type: "text", value: "every week" },
    ],
    [
      { type: "link", name: "Ideas", path: "inbox/ideas.md" },
      { type: "text", value: "Sketch v2" },
      { type: "text", value: "todo" },
      { type: "text", value: "none" },
      { type: "null" },
      { type: "null" },
      { type: "list", items: [] },
      { type: "number", value: 3 },
      { type: "text", value: "inbox/ideas.md" },
      { type: "number", value: 7 },
      { type: "null" },
      { type: "null" },
      { type: "null" },
    ],
  ],
  total: 2,
};

describe("renderTaskQueryResult", () => {
  const parsed = parseTaskQuery("not done\nshow urgency\nview list");

  it("renders checkbox status, priority badge, tags and urgency chip", () => {
    const html = renderTaskQueryResult(TASK_RESULT, parsed);
    expect(html).toContain('data-status="in_progress"');
    expect(html).toContain('data-status="todo"');
    expect(html).toContain("Ship ADR-040");
    expect(html).toContain("cm-task-priority--high");
    expect(html).toContain("#work");
    expect(html).toContain("urgency 8");
    expect(html).toContain("cm-task-backlink");
  });

  it("renders table view with aligned metadata and source location", () => {
    const html = renderTaskQueryResult(
      TASK_RESULT,
      parseTaskQuery("not done\nview table"),
      { interactive: true },
    );
    expect(html).toContain("cm-task-table-header");
    expect(html).toContain("cm-task-table-row");
    expect(html).toContain('aria-label="In progress"');
    expect(html).toContain("cm-task-date--due");
    expect(html).toContain("cm-task-table-line");
    expect(html).toContain('data-tq-menu="edit"');
    expect(html).not.toContain("cm-task-list");
  });

  it("renders grouped output when group by status is requested", () => {
    const g = parseTaskQuery("group by status");
    const html = renderTaskQueryResult(TASK_RESULT, g);
    expect(html).toContain("cm-task-group-title");
    expect(html).toContain("in_progress");
    expect(html).toContain("todo");
  });

  it("renders an empty state for no rows", () => {
    const html = renderTaskQueryResult(
      { columns: [], rows: [], total: 0 },
      parseTaskQuery("done"),
    );
    expect(html).toContain("cm-task-empty");
  });

  it("surfaces unsupported instructions in the footer", () => {
    const p = parseTaskQuery("bogus line");
    const html = renderTaskQueryResult(TASK_RESULT, p);
    expect(html).toContain("cm-task-unsupported");
    expect(html).toContain("bogus line");
  });

  it("renders start, created and recurrence chips when present", () => {
    const html = renderTaskQueryResult(
      TASK_RESULT,
      parseTaskQuery("not done\nview list"),
    );
    expect(html).toContain("cm-task-date--start");
    expect(html).toContain("▶️ 2026-09-11");
    expect(html).toContain("cm-task-date--created");
    expect(html).toContain("➕ 2026-09-01");
    expect(html).toContain("cm-task-recurrence");
    expect(html).toContain("🔁 every week");
  });

  it("suppresses the anchor chips when hidden", () => {
    const html = renderTaskQueryResult(
      TASK_RESULT,
      parseTaskQuery(
        "hide start date\nhide created date\nhide recurrence rule",
      ),
    );
    expect(html).not.toContain("cm-task-date--start");
    expect(html).not.toContain("cm-task-date--created");
    expect(html).not.toContain("cm-task-recurrence");
    expect(html).toContain("📅 2026-09-15");
    expect(html).toContain("🛫 2026-09-10");
  });

  it("labels anchor group buckets with their no-<field> placeholders", () => {
    const byStart = parseTaskQuery("group by start");
    const startHtml = renderTaskQueryResult(TASK_RESULT, byStart);
    expect(startHtml).toContain("2026-09-11");
    expect(startHtml).toContain("no start date");

    const byCreated = parseTaskQuery("group by created");
    const createdHtml = renderTaskQueryResult(TASK_RESULT, byCreated);
    expect(createdHtml).toContain("2026-09-01");
    expect(createdHtml).toContain("no created date");

    const byRecurrence = parseTaskQuery("group by recurrence");
    const recurrenceHtml = renderTaskQueryResult(TASK_RESULT, byRecurrence);
    expect(recurrenceHtml).toContain("every week");
    expect(recurrenceHtml).toContain("no recurrence");
  });

  it("emits data-path/data-line on rows and checkboxes for row actions", () => {
    const html = renderTaskQueryResult(TASK_RESULT, parsed);
    expect(html).toContain(
      'class="cm-task-item" data-path="docs/plan.md" data-line="3"',
    );
    expect(html).toContain(
      'class="cm-task-checkbox" data-status="in_progress" data-path="docs/plan.md" data-line="3"',
    );
  });

  it("emits the toolbar slot unless hidden", () => {
    expect(
      renderTaskQueryResult(TASK_RESULT, parsed, { interactive: true }),
    ).toContain('class="cm-task-toolbar"');
    const hidden = renderTaskQueryResult(
      TASK_RESULT,
      parseTaskQuery("hide toolbar"),
      { interactive: true },
    );
    expect(hidden).not.toContain('class="cm-task-toolbar"');
  });

  it("renders limit presets, a custom input and a No limit row", () => {
    const html = renderTaskQueryResult(TASK_RESULT, parsed, {
      interactive: true,
    });
    expect(html).toContain('data-tq-limit="25"');
    expect(html).toContain('data-tq-limit="500"');
    expect(html).toContain('placeholder="Custom…"');
    expect(html).toContain('data-tq="limit-clear"');
    expect(html).toContain(">No limit<");
  });

  it("highlights the active limit preset", () => {
    const html = renderTaskQueryResult(
      TASK_RESULT,
      parseTaskQuery("limit 100"),
      { interactive: true },
    );
    expect(html).toContain(
      'class="cm-task-limit-chip cm-task-limit-chip--checked" data-tq-limit="100"',
    );
    expect(html).not.toContain(
      'class="cm-task-limit-chip cm-task-limit-chip--checked" data-tq-limit="25"',
    );
  });
});

const READY: DataState<QueryResult> = { status: "ready", value: TASK_RESULT };

describe("taskQueryBlockSpec", () => {
  afterEach(() => document.body.replaceChildren());

  it("claims only tasks fences with a body", () => {
    const claim = taskQueryBlockSpec.claim;
    expect(claim({ node: "FencedCode", info: "tasks", bodyLength: 9, raw: false })).toBe(true);
    expect(claim({ node: "TasksQuery", info: "", bodyLength: 9, raw: false })).toBe(true);
    expect(claim({ node: "FencedCode", info: "dql", bodyLength: 9, raw: false })).toBe(false);
    expect(claim({ node: "FencedCode", info: "tasks", bodyLength: 0, raw: false })).toBe(false);
  });

  it("mounts the rendered result from the ready state", () => {
    const { ui } = blockUi(READY, {});
    const mounted = taskQueryBlockSpec.mount(blockSource("tasks", "not done\nview list"), ui);
    expect(mounted.el.className).toBe("cm-task-result");
    expect(mounted.el.innerHTML).toContain("cm-task-item");
    expect(mounted.el.querySelector(".cm-task-loading")).toBeNull();
  });

  it("keeps the previous rows visible while a refresh is in flight", () => {
    const { ui } = blockUi(
      { status: "loading", previous: TASK_RESULT },
      {},
    );
    const mounted = taskQueryBlockSpec.mount(blockSource("tasks", "not done\nview list"), ui);
    expect(mounted.el.innerHTML).toContain("cm-task-item");
    expect(mounted.el.querySelector(".cm-task-loading")).toBeNull();

    const loading = blockUi<QueryResult>({ status: "loading" }, {});
    const placeholder = taskQueryBlockSpec.mount(
      blockSource("tasks", "not done\nview list"),
      loading.ui,
    );
    expect(placeholder.el.innerHTML).toContain("cm-task-loading");
  });

  it("paints an error state when the engine rejects", () => {
    const { ui } = blockUi<QueryResult>(
      { status: "error", error: new Error("boom") },
      {},
    );
    const mounted = taskQueryBlockSpec.mount(blockSource("tasks", "not done\nview list"), ui);
    expect(mounted.el.innerHTML).toContain("Task query error: Error: boom");
  });

  it("re-emits into the same element on update (no remount)", () => {
    const first = blockUi<QueryResult>({ status: "loading" }, {});
    const mounted = taskQueryBlockSpec.mount(
      blockSource("tasks", "not done\nview list"),
      first.ui,
    );
    const el = mounted.el;
    document.body.appendChild(el);
    expect(el.innerHTML).toContain("cm-task-loading");

    const second = blockUi<QueryResult>(READY, {});
    mounted.update!(blockSource("tasks", "not done\nview list"), second.ui);

    expect(mounted.el).toBe(el);
    expect(el.innerHTML).toContain("cm-task-item");
    // The update path re-renders the mounted shell; it must not rebind (a new
    // binding would stack document listeners) or dispose the handle.
    expect(first.disposers).toHaveLength(1);
  });

  it("wires toolbar edits through ui.edit without an EditorView", () => {
    const { ui, edit } = blockUi(READY, {});
    const mounted = taskQueryBlockSpec.mount(blockSource("tasks", "not done\nview list"), ui);
    document.body.appendChild(mounted.el);

    const chip = mounted.el.querySelector<HTMLElement>("[data-tq-limit='100']");
    expect(chip).not.toBeNull();
    chip!.click();

    expect(edit).toHaveBeenCalledTimes(1);
    const change = edit.mock.calls[0][0] as {
      from: number;
      to: number;
      insert: string;
    };
    expect(change.insert).toContain("limit 100");
    expect(change.insert).toContain("not done");
  });

  it("releases its document listener on dispose", () => {
    const { ui, disposers } = blockUi(READY, {});
    const mounted = taskQueryBlockSpec.mount(blockSource("tasks", "not done\nview list"), ui);
    expect(disposers).toHaveLength(1);
    expect(() => disposers[0]()).not.toThrow();
    mounted.el.remove();
  });

  it("builds the data request from the day and the block body", () => {
    const runTasks = vi.fn().mockResolvedValue(TASK_RESULT);
    const request = taskQueryBlockSpec.fetch!(blockSource("tasks", "not done"), {
      runTasksQuery: runTasks,
    });
    expect(request).not.toBeNull();
    expect(request!.key).toMatch(/^\d{4}-\d{2}-\d{2}::not done$/);

    const again = taskQueryBlockSpec.fetch!(blockSource("tasks", "not done"), {
      runTasksQuery: runTasks,
    });
    expect(again!.key).toBe(request!.key);
    expect(runTasks).not.toHaveBeenCalled();
  });

  it("returns no request when the task engine is not wired", () => {
    expect(taskQueryBlockSpec.fetch!(blockSource("tasks", "not done"), {})).toBeNull();
  });

  it("shows the engine-missing box for the idle state", () => {
    const { ui } = blockUi<QueryResult>({ status: "idle" }, {});
    expect(
      taskQueryBlockSpec.mount(blockSource("tasks", "not done"), ui).el.innerHTML,
    ).toContain("Task engine not available");
  });

  it("resolves the body from fence line arithmetic, not a substring search", () => {
    // The body repeats the fence info token: any indexOf(body) over the block
    // text would land inside the opening fence.
    const source: BlockSource = {
      text: "```tasks\ntasks\n```",
      body: "tasks",
      info: "tasks",
      from: 0,
      to: 18,
      mode: "live",
      raw: false,
    };
    const { ui, edit } = blockUi(READY, {});
    const mounted = taskQueryBlockSpec.mount(source, ui);
    document.body.appendChild(mounted.el);

    mounted.el.querySelector<HTMLElement>("[data-tq-limit='100']")!.click();

    expect(edit).toHaveBeenCalledTimes(1);
    const change = edit.mock.calls[0][0] as { from: number; to: number };
    expect(change.from).toBe("```tasks\n".length);
    expect(change.to).toBe(source.to - "\n```".length);
  });

  it("discards a result that resolves after its signal aborted", async () => {
    let release: (result: QueryResult) => void = () => {};
    const runTasks = vi.fn(
      () => new Promise<QueryResult>((resolve) => (release = resolve)),
    );
    const request = taskQueryBlockSpec.fetch!(blockSource("tasks", "not done"), {
      runTasksQuery: runTasks,
    })!;

    const controller = new AbortController();
    const loading = request.load(controller.signal);
    controller.abort();
    release(TASK_RESULT);

    await expect(loading).rejects.toThrow(/aborted/);
  });
});

describe("no module-level widget state", () => {
  it("renders identical output on two independent mounts", () => {
    const first = blockUi(READY, {});
    const second = blockUi(READY, {});
    const a = taskQueryBlockSpec.mount(blockSource("tasks", "not done\nview list"), first.ui);
    const b = taskQueryBlockSpec.mount(blockSource("tasks", "not done\nview list"), second.ui);
    expect(b.el.innerHTML).toBe(a.el.innerHTML);
  });
});

describe("```tasks block end-to-end through createEditorExtensions", () => {
  afterEach(() => document.body.replaceChildren());

  it("renders a task list widget for a tasks fenced block", async () => {
    const runTasks = vi.fn().mockResolvedValue(TASK_RESULT);
    const parent = document.createElement("div");
    document.body.appendChild(parent);

    const view = new EditorView({
      state: EditorState.create({
        doc: "before\n```tasks\nnot done\n```\nafter",
        extensions: createEditorExtensions({ runTasksQuery: runTasks }),
      }),
      parent,
    });
    // Let the async widget fetch settle.
    await vi.waitFor(() => {
      expect(parent.innerHTML).toContain("cm-task-table-row");
    });
    expect(parent.innerHTML).toContain("Ship ADR-040");
    // The query sent to the engine is the parsed TaskQuery.
    expect(runTasks).toHaveBeenCalledWith(
      expect.objectContaining({
        filters: [{ field: "status", op: "not_done", value: "" }],
      }),
    );
    view.destroy();
  });

  it("does not render for non-tasks fenced blocks", async () => {
    const runTasks = vi.fn();
    const parent = document.createElement("div");
    document.body.appendChild(parent);

    const view = new EditorView({
      state: EditorState.create({
        doc: '```dql\nTABLE FROM "/"\n```',
        extensions: createEditorExtensions({ runTasksQuery: runTasks }),
      }),
      parent,
    });
    await Promise.resolve();
    expect(parent.innerHTML).not.toContain("cm-task-item");
    expect(runTasks).not.toHaveBeenCalled();
    view.destroy();
  });

  it("applies a limit preset click by rewriting the block body", async () => {
    const runTasks = vi.fn().mockResolvedValue(TASK_RESULT);
    const parent = document.createElement("div");
    document.body.appendChild(parent);

    const view = new EditorView({
      state: EditorState.create({
        doc: "before\n```tasks\nnot done\n```\nafter",
        extensions: createEditorExtensions({ runTasksQuery: runTasks }),
      }),
      parent,
    });
    await vi.waitFor(() => {
      expect(parent.querySelector(".cm-task-toolbar")).not.toBeNull();
    });

    const toolbar = parent.querySelector<HTMLElement>(".cm-task-toolbar");
    expect(toolbar).not.toBeNull();
    const summary = toolbar!.querySelector<HTMLElement>(
      ".cm-task-toolbar-popover > summary",
    );
    summary!.click();
    const chip = toolbar!.querySelector<HTMLElement>("[data-tq-limit='100']");
    expect(chip).not.toBeNull();
    chip!.click();

    const doc = view.state.doc.toString();
    expect(doc).toContain("limit 100");
    expect(doc).toContain("not done");
    view.destroy();
  });
});
