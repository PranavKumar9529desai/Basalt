import { describe, expect, it, vi } from "vitest";
import {
  CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  suggestionProviders,
  suggestionProviderList,
  registerSuggestionProvider,
  resolveSuggestionResult,
} from "../../src/suggestions/registry";
import type { SuggestionProvider } from "../../src/suggestions/types";

const result = (label: string): CompletionResult => ({
  from: 0,
  options: [{ label }],
  filter: false,
});

function stubProvider(
  id: string,
  priority: number,
  outcome: CompletionResult | null,
  calls: string[],
): SuggestionProvider {
  return {
    id,
    priority,
    async provide() {
      calls.push(id);
      return outcome;
    },
  };
}

function createView(
  doc: string,
  providers: SuggestionProvider[],
  pos = doc.length,
): EditorView {
  return new EditorView({
    state: EditorState.create({
      doc,
      selection: { anchor: pos },
      extensions: [suggestionProviders(providers)],
    }),
  });
}

function contextAt(view: EditorView, pos = view.state.doc.length) {
  return new CompletionContext(view.state, pos, true);
}

/** `CompletionContext.aborted` is a getter driven by CodeMirror internals, so a
 *  test cannot flip it on a real instance. The resolver only reads `state`,
 *  `pos` and `aborted`, so a structural double stands in. */
function mutableContextAt(view: EditorView, aborted = false) {
  const context = {
    state: view.state,
    pos: view.state.doc.length,
    explicit: true,
    aborted,
  };
  return context as unknown as CompletionContext;
}

interface ProviderTableRow {
  name: string;
  outcomes: (string | null)[];
  expected: string | null;
  calls: string[];
}

const providerTable: ProviderTableRow[] = [
  {
    name: "all providers null falls off the end",
    outcomes: [null, null, null, null],
    expected: null,
    calls: ["p40", "p30", "p20", "p10"],
  },
  {
    name: "null at the top falls through to the next result",
    outcomes: [null, "a", "b", "c"],
    expected: "a",
    calls: ["p40", "p30"],
  },
  {
    name: "highest-priority result wins immediately",
    outcomes: ["a", "b", "c", "d"],
    expected: "a",
    calls: ["p40"],
  },
  {
    name: "a single answer at the bottom",
    outcomes: [null, null, null, "d"],
    expected: "d",
    calls: ["p40", "p30", "p20", "p10"],
  },
];

describe("suggestion provider registry", () => {
  it("consults providers in descending priority order", () => {
    const calls: string[] = [];
    const state = EditorState.create({
      extensions: [
        suggestionProviders([
          stubProvider("p10", 10, null, calls),
          stubProvider("p40", 40, null, calls),
          stubProvider("p20", 20, null, calls),
          stubProvider("p30", 30, null, calls),
        ]),
      ],
    });
    expect(suggestionProviderList(state).map((provider) => provider.id)).toEqual([
      "p40",
      "p30",
      "p20",
      "p10",
    ]);
  });

  it("composes seeds from multiple suggestionProviders() calls", () => {
    const state = EditorState.create({
      extensions: [
        suggestionProviders([stubProvider("seeded-first", 20, null, [])]),
        suggestionProviders([stubProvider("seeded-second", 10, null, [])]),
      ],
    });
    expect(suggestionProviderList(state).map((provider) => provider.id)).toEqual([
      "seeded-first",
      "seeded-second",
    ]);
  });

  it.each(providerTable)("$name", async ({ outcomes, expected, calls }) => {
    const seen: string[] = [];
    const priorities = [40, 30, 20, 10];
    const ids = ["p40", "p30", "p20", "p10"];
    const view = createView(
      "text",
      ids.map((id, index) => {
        const outcome = outcomes[index];
        return stubProvider(
          id,
          priorities[index],
          outcome === null ? null : result(outcome),
          seen,
        );
      }),
    );

    const resolved = await resolveSuggestionResult(contextAt(view));
    expect(resolved?.options[0].label ?? null).toBe(expected);
    expect(seen).toEqual(calls);
    view.destroy();
  });

  it("lets a lower-priority provider answer when a higher one returns null for the line (#2780)", async () => {
    const seen: string[] = [];
    const higher: SuggestionProvider = {
      id: "plugin",
      priority: 100,
      async provide(context) {
        seen.push("plugin");
        // Plug-in declines this line; the built-in below it must still answer
        // for the very same position.
        return context.state.doc.lineAt(context.pos).text.startsWith("TODO ")
          ? null
          : result("plugin");
      },
    };
    const builtin = stubProvider("builtin", 1, result("builtin"), seen);
    const view = createView("TODO write tests", [higher, builtin], 10);

    const resolved = await resolveSuggestionResult(contextAt(view, 10));
    expect(resolved?.options[0].label).toBe("builtin");
    expect(seen).toEqual(["plugin", "builtin"]);
    view.destroy();
  });

  it("falls through when a provider rejects", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const failing: SuggestionProvider = {
      id: "failing",
      priority: 30,
      async provide() {
        throw new Error("ipc down");
      },
    };
    const view = createView("text", [
      failing,
      stubProvider("fallback", 10, result("fallback"), []),
    ]);

    const resolved = await resolveSuggestionResult(contextAt(view));
    expect(resolved?.options[0].label).toBe("fallback");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain("failing");
    warn.mockRestore();
    view.destroy();
  });

  it("registers and disposes providers at runtime", async () => {
    const view = createView("text", []);
    const registration = registerSuggestionProvider(
      view,
      stubProvider("dynamic", 50, result("dynamic"), []),
    );
    expect(
      (await resolveSuggestionResult(contextAt(view)))?.options[0].label,
    ).toBe("dynamic");

    registration.dispose();
    expect(await resolveSuggestionResult(contextAt(view))).toBeNull();
    view.destroy();
  });

  it("disposes only the registration it owns", async () => {
    const view = createView("text", []);
    const first = registerSuggestionProvider(
      view,
      stubProvider("first", 50, result("first"), []),
    );
    registerSuggestionProvider(
      view,
      stubProvider("second", 10, result("second"), []),
    );

    first.dispose();
    expect(
      (await resolveSuggestionResult(contextAt(view)))?.options[0].label,
    ).toBe("second");
    view.destroy();
  });

  it("keeps registrations per editor rather than in module state", async () => {
    const first = createView("text", []);
    const second = createView("text", []);
    registerSuggestionProvider(
      first,
      stubProvider("only-first", 50, result("x"), []),
    );

    expect(suggestionProviderList(second.state)).toEqual([]);
    expect(await resolveSuggestionResult(contextAt(second))).toBeNull();
    first.destroy();
    second.destroy();
  });

  it("throws when the registry is not installed", () => {
    const view = new EditorView({
      state: EditorState.create({ doc: "text" }),
    });
    expect(() =>
      registerSuggestionProvider(view, stubProvider("x", 0, null, [])),
    ).toThrow(/registry/);
    view.destroy();
  });

  it("consults no provider when the context is already aborted", async () => {
    const seen: string[] = [];
    const view = createView("hello", [
      stubProvider("first", 10, result("first"), seen),
      stubProvider("second", 1, result("second"), seen),
    ]);
    const context = mutableContextAt(view, true);
    expect(await resolveSuggestionResult(context)).toBeNull();
    expect(seen).toEqual([]);
    view.destroy();
  });

  it("stops after a slow provider once the context aborts", async () => {
    const seen: string[] = [];
    const gate = Promise.withResolvers<void>();
    const slow: SuggestionProvider = {
      id: "slow",
      priority: 10,
      async provide(context) {
        seen.push("slow");
        await gate.promise;
        // The user typed while this provider was pending. The structural double
        // is writable where CodeMirror's getter is read-only.
        const live = context as unknown as { aborted: boolean };
        live.aborted = true;
        return null;
      },
    };
    const fast = stubProvider("fast", 1, result("fast"), seen);
    const view = createView("hello", [slow, fast]);

    const pending = resolveSuggestionResult(mutableContextAt(view));
    gate.resolve();

    expect(await pending).toBeNull();
    expect(seen).toEqual(["slow"]);
    view.destroy();
  });
});
