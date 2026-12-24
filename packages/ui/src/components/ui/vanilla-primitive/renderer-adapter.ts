/**
 * The single adapter module owning every private `@ui-sdk/core/renderer`
 * import for the vanilla primitive mounts (ADR-0151). Controls and dialog code
 * import these bindings from here; an upstream renderer change is a one-file
 * fix.
 */
import {
  attrs,
  present,
  ref,
  subscribe,
  takeOwnId,
} from "@ui-sdk/core/renderer";

export { attrs, present, ref, subscribe, takeOwnId };
