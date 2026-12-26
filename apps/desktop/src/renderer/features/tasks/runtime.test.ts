import type { TaskLineResult } from "@workspace/platform";
import { describe, expect, it, vi } from "vitest";

import type { TaskRowQueriesPort } from "./lib/taskRowService";
import {
  activateTasksRuntime,
  createTasksFeatureState,
  installTasksFeatureState,
  tasksRuntimeDescriptor,
} from "./runtime";
import { getTasksFeatureState } from "./lib/tasksFeatureState";

const lineResult: TaskLineResult = {
  raw: "- [ ] Buy milk",
  status_char: " ",
  description: "Buy milk",
  signifiers: {
    priority: null,
    created: null,
    due: null,
    scheduled: null,
    start: null,
    done: null,
    cancelled: null,
    recurrence: null,
    id: null,
    depends_on: [],
    on_completion: null,
    tags: [],
  },
};

function fakeQueries(): TaskRowQueriesPort {
  return {
    getTaskLine: vi.fn(async () => lineResult),
    toggleTask: vi.fn(async () => "x"),
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe("tasks runtime activation", () => {
  it("exposes consistent metadata and reads/toggles through injected queries", async () => {
    expect(tasksRuntimeDescriptor.id).toBe("tasks");
    expect(tasksRuntimeDescriptor.name).toBe("tasks");
    expect(tasksRuntimeDescriptor.activate).toBe(activateTasksRuntime);

    const queries = fakeQueries();
    const runtime = activateTasksRuntime({ queries: () => queries });
    expect(runtime.id).toBe("tasks");
    expect(runtime.name).toBe("tasks");
    expect(runtime.controller).toBe(runtime.service);

    await expect(runtime.getTaskLine("a.md", 2)).resolves.toEqual(lineResult);
    expect(queries.getTaskLine).toHaveBeenCalledWith({
      path: "a.md",
      line_number: 2,
    });

    await expect(
      runtime.toggleTaskRow("a.md", 2, [" ", "x"], "- [ ] Buy milk"),
    ).resolves.toBe("x");
    expect(queries.toggleTask).toHaveBeenCalledWith({
      path: "a.md",
      line_number: 2,
      expected_line: "- [ ] Buy milk",
      status_sequence: [" ", "x"],
    });
    runtime.dispose();
  });

  it("reset fences in-flight toggles and dispose rejects further reads", async () => {
    const toggle = deferred<string>();
    const queries: TaskRowQueriesPort = {
      getTaskLine: vi.fn(async () => lineResult),
      toggleTask: vi.fn(() => toggle.promise),
    };
    const runtime = activateTasksRuntime({ queries: () => queries });
    const pending = runtime.toggleTaskRow("a.md", 1);
    runtime.reset();
    toggle.resolve("x");
    await expect(pending).resolves.toBeNull();

    runtime.dispose();
    runtime.dispose();
    await expect(runtime.toggleTaskRow("a.md", 1)).resolves.toBeNull();
    await expect(runtime.getTaskLine("a.md", 1)).rejects.toThrow("disposed");
  });

  it("resets/disposes owned task context and row service across runtime install", async () => {
    const oldState = createTasksFeatureState();
    oldState.setContext({ getActivePath: () => "/old.md" });
    expect(oldState.getContext().getActivePath()).toBe("/old.md");
    installTasksFeatureState(oldState);
    expect(getTasksFeatureState()).toBe(oldState);

    oldState.reset();
    expect(oldState.getContext().getActivePath()).toBe("/old.md");
    oldState.dispose();
    expect(oldState.getContext().getActivePath()).toBeNull();

    installTasksFeatureState(null);
    expect(getTasksFeatureState()).toBeNull();
    const nextState = createTasksFeatureState();
    installTasksFeatureState(nextState);
    expect(getTasksFeatureState()).toBe(nextState);
    expect(nextState.getContext().getActivePath()).toBeNull();
    installTasksFeatureState(null);
    installTasksFeatureState(createTasksFeatureState());
  });
});
