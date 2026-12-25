import { describe, expect, it } from "vitest";
import {
  createSnippetsController,
  type SnippetQueriesPort,
} from "./useSnippetsController";

describe("createSnippetsController", () => {
  it("loads snippets, toggles optimistically, applies CSS, and disposes cleanly", async () => {
    const enabledRequests: Array<{ id: string; enabled: boolean }> = [];
    let listVersion = 0;
    const appliedCss: string[] = [];
    const queries: SnippetQueriesPort = {
      async list_snippets() {
        listVersion += 1;
        return {
          ok: true,
          value: [
            {
              id: "cards.css",
              name: "cards",
              enabled: enabledRequests.at(-1)?.enabled ?? false,
              mtime: 100,
            },
          ],
        };
      },
      async set_snippet_enabled({ id, enabled }) {
        enabledRequests.push({ id, enabled });
        return {
          ok: true,
          value: {
            compiledCss: `.cards { gap: ${enabled ? 8 : 0}px; }`,
          },
        };
      },
    };

    const ctrl = createSnippetsController({
      queries,
      applyCss: (css) => appliedCss.push(css),
      autoLoad: false,
    });

    await ctrl.refresh();
    expect(ctrl.snippets.get()).toEqual([
      { id: "cards.css", name: "cards", enabled: false, mtime: 100 },
    ]);
    expect(ctrl.loading.get()).toBe(false);
    expect(listVersion).toBe(1);

    await ctrl.toggleSnippet("cards.css", true);
    expect(ctrl.snippets.get()[0]?.enabled).toBe(true);
    expect(enabledRequests).toEqual([{ id: "cards.css", enabled: true }]);
    expect(appliedCss).toEqual([".cards { gap: 8px; }"]);

    ctrl.dispose();
    await ctrl.toggleSnippet("cards.css", false);
    expect(enabledRequests).toHaveLength(1);
    expect(appliedCss).toHaveLength(1);
  });

  it("rolls back optimistic state by refreshing when a toggle fails", async () => {
    let failToggle = true;
    const appliedCss: string[] = [];
    const ctrl = createSnippetsController({
      queries: {
        async list_snippets() {
          return {
            ok: true,
            value: [
              { id: "cards.css", name: "cards", enabled: false, mtime: 100 },
            ],
          };
        },
        async set_snippet_enabled() {
          if (failToggle) {
            return {
              ok: false as const,
              error: {
                code: "internal" as const,
                endpoint: "set_snippet_enabled",
                message: "boom",
              },
            };
          }
          return { ok: true as const, value: { compiledCss: ".ok {}" } };
        },
      },
      applyCss: (css) => appliedCss.push(css),
      autoLoad: false,
    });

    const consoleError = console.error;
    console.error = () => {};
    try {
      await ctrl.toggleSnippet("cards.css", true);
      await Promise.resolve();
      expect(ctrl.snippets.get()[0]?.enabled).toBe(false);
      expect(appliedCss).toEqual([]);

      failToggle = false;
      await ctrl.toggleSnippet("cards.css", true);
      expect(ctrl.snippets.get()[0]?.enabled).toBe(true);
      expect(appliedCss).toEqual([".ok {}"]);
    } finally {
      console.error = consoleError;
      ctrl.dispose();
    }
  });
});
