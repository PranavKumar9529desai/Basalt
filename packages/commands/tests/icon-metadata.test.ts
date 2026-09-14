import { describe, expect, it } from "vitest";
import COMMANDS from "../src/commands.json";
import { resolveIcon } from "../src/icons";

/**
 * Pins the commands.json ↔ icons.ts name link. The ICONS map is the only
 * place command icons resolve; a name added to commands.json without a
 * matching resolver entry silently renders the palette row icon-less
 * (registry commands: `resolveIcon` → `undefined` → no icon element).
 * This drifted five times before the guard existed (IconCalendar,
 * IconChevronLeft/Right, IconArrowRight, IconLayoutGrid).
 */
describe("command icon metadata", () => {
  it("every commands.json icon name resolves through the ICONS map", () => {
    const icons = [
      ...new Set(COMMANDS.map((c) => c.icon).filter((n): n is string => !!n)),
    ];
    expect(icons.length).toBeGreaterThan(0);
    for (const name of icons) {
      expect(
        resolveIcon(name),
        `missing ICONS resolver entry for "${name}" (add it to icons.ts)`,
      ).toBeDefined();
    }
  });
});
