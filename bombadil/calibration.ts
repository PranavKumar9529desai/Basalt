/**
 * Calibration spec — deliberately false, and that is the point.
 *
 * A property-based suite that always passes may be checking nothing: the field
 * notes on Bombadil record default properties catching 0 of 30 planted faults.
 * Running this file proves the harness in front of you reports violations with
 * exit code 2 and writes a trace, so a green run of `specification.ts` means the
 * properties held rather than that they never fired.
 *
 *   bun run test:pbt:calibrate     # expect exit 2
 */
import { always } from "@antithesishq/bombadil";
import { actions, registerCustomAction } from "@antithesishq/bombadil/browser";

// Bombadil refuses a specification with no action generators, so this one has an
// action that does nothing at all: the only thing under test is the reporter.
const noop = registerCustomAction("noop", async () => {});

export const idle = actions(() => [noop()]);

export const deliberatelyFalse = always(() => false);
