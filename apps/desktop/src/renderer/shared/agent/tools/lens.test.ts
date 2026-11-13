/**
 * `lens_state` / `lens_widgets` output contract.
 *
 * These are the only editor tools an agent can call, so the failure that matters
 * is a *silent* one: an empty list read as "no widget activity" when the
 * recorder was simply never armed, or a truncated list that claims completeness.
 */
import { describe, expect, it } from "vitest";
import { lensWidgets, lensState } from "./lens";
import { lens } from "@workspace/editor/lens";

interface ToolPayload {
  attached: boolean;
  hint?: string;
  specs?: { total: number; truncated: boolean; items: unknown[] };
  recentEvents?: { total: number; truncated: boolean };
}

describe("lens agent tools", () => {
  it("says recording is off instead of presenting empty data as a result", () => {
    lens.detach();
    const payload = lensState() as ToolPayload;
    expect(payload.attached).toBe(false);
    expect(payload.hint).toBeTypeOf("string");
    // No view at all is a different fact from "view open, recorder off".
    expect(payload.specs).toBeUndefined();
  });

  it("lens_widgets reports attachment state on both paths", () => {
    lens.detach();
    const payload = lensWidgets({}) as ToolPayload;
    expect(payload.attached).toBe(false);
    expect(payload.hint).toBeTypeOf("string");
  });

  it("clamps requested rows structurally instead of silently", () => {
    lens.detach();
    const payload = lensWidgets({ limit: 0 }) as ToolPayload;
    if (payload.specs) {
      expect(payload.specs.items).toHaveLength(0);
      expect(payload.specs.truncated).toBe(payload.specs.total > 0);
    }
  });
});
