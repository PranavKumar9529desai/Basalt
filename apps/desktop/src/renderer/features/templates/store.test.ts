import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createTemplatesPresentation,
  rankTemplatesByRecents,
  type TemplatesPresentation,
} from "./store";

let useTemplatePickerStore: TemplatesPresentation["picker"];
let useTemplateRecentsStore: TemplatesPresentation["recents"];
let templates: TemplatesPresentation;
const listTemplateNames = vi.fn<() => Promise<string[]>>(async () => []);

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
} {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

describe("rankTemplatesByRecents", () => {
  it("places recent templates at the top in recent order, remaining alphabetically", () => {
    const names = ["zebra.md", "meeting.md", "daily.md", "alpha.md"];
    const recents = ["daily.md", "zebra.md"];
    const sorted = rankTemplatesByRecents(names, recents);

    expect(sorted).toEqual(["daily.md", "zebra.md", "alpha.md", "meeting.md"]);
  });

  it("handles empty recents", () => {
    const names = ["meeting.md", "alpha.md"];
    expect(rankTemplatesByRecents(names, [])).toEqual(["alpha.md", "meeting.md"]);
  });
});

describe("useTemplateRecentsStore", () => {
  beforeEach(() => {
    templates = createTemplatesPresentation({
      listTemplateNames: () => listTemplateNames(),
      readTemplate: async () => "",
    });
    useTemplatePickerStore = templates.picker;
    useTemplateRecentsStore = templates.recents;
  });

  it("records recent templates and caps at 10 items", () => {
    useTemplateRecentsStore.getState().clearRecents();
    expect(useTemplateRecentsStore.getState().recentTemplates).toEqual([]);

    useTemplateRecentsStore.getState().recordRecent("t1.md");
    useTemplateRecentsStore.getState().recordRecent("t2.md");
    expect(useTemplateRecentsStore.getState().recentTemplates).toEqual(["t2.md", "t1.md"]);

    for (let i = 3; i <= 15; i++) {
      useTemplateRecentsStore.getState().recordRecent(`t${i}.md`);
    }
    const recents = useTemplateRecentsStore.getState().recentTemplates;
    expect(recents).toHaveLength(10);
    expect(recents[0]).toBe("t15.md");
  });

  it("reset clears the recents and stays clean when repeated", () => {
    useTemplateRecentsStore.getState().recordRecent("a.md");
    useTemplateRecentsStore.getState().recordRecent("b.md");

    useTemplateRecentsStore.getState().reset();
    expect(useTemplateRecentsStore.getState().recentTemplates).toEqual([]);

    useTemplateRecentsStore.getState().reset();
    expect(useTemplateRecentsStore.getState().recentTemplates).toEqual([]);
  });
});

describe("useTemplatePickerStore", () => {
  beforeEach(() => {
    listTemplateNames.mockReset();
    listTemplateNames.mockResolvedValue([]);
    templates = createTemplatesPresentation({
      listTemplateNames: () => listTemplateNames(),
      readTemplate: async () => "",
    });
    useTemplatePickerStore = templates.picker;
    useTemplateRecentsStore = templates.recents;
  });

  it("open loads templates ranked by recents, reset clears the picker", async () => {
    listTemplateNames.mockResolvedValue(["b.md", "a.md"]);
    useTemplatePickerStore.getState().open();
    await flushMicrotasks();

    const opened = useTemplatePickerStore.getState();
    expect(opened.isOpen).toBe(true);
    expect(opened.templates).toEqual(["a.md", "b.md"]);
    expect(opened.isLoading).toBe(false);
    expect(opened.error).toBeNull();

    useTemplatePickerStore.getState().reset();
    const reset = useTemplatePickerStore.getState();
    expect(reset.isOpen).toBe(false);
    expect(reset.templates).toEqual([]);
    expect(reset.isLoading).toBe(false);
    expect(reset.error).toBeNull();
  });

  it("close during a load drops the late result", async () => {
    const load = deferred<string[]>();
    listTemplateNames.mockImplementationOnce(() => load.promise);

    const store = useTemplatePickerStore.getState();
    store.open();
    store.close();
    load.resolve(["late.md"]);
    await flushMicrotasks();

    const state = useTemplatePickerStore.getState();
    expect(state.isOpen).toBe(false);
    expect(state.templates).toEqual([]);
    expect(state.isLoading).toBe(false);
  });

  it("reset during a load drops the late result", async () => {
    const load = deferred<string[]>();
    listTemplateNames.mockImplementationOnce(() => load.promise);

    useTemplatePickerStore.getState().open();
    useTemplatePickerStore.getState().reset();
    load.resolve(["late.md"]);
    await flushMicrotasks();

    const state = useTemplatePickerStore.getState();
    expect(state.isOpen).toBe(false);
    expect(state.templates).toEqual([]);
    expect(state.isLoading).toBe(false);
  });

  it("a superseded open does not overwrite a newer open", async () => {
    const first = deferred<string[]>();
    const second = deferred<string[]>();
    listTemplateNames
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise);

    const store = useTemplatePickerStore.getState();
    store.open();
    store.close();
    store.open();

    second.resolve(["new.md"]);
    await flushMicrotasks();
    expect(useTemplatePickerStore.getState().templates).toEqual(["new.md"]);

    first.resolve(["old.md"]);
    await flushMicrotasks();
    const state = useTemplatePickerStore.getState();
    expect(state.templates).toEqual(["new.md"]);
    expect(state.isOpen).toBe(true);
    expect(state.isLoading).toBe(false);
  });
});
