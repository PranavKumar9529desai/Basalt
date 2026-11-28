/**
 * Runtime probe for palette entrance motion.
 *
 * Opens the command palette through its existing surface, then asserts the
 * scrim carries the fade while the palette frame keeps its rows still.
 *
 *   bun run agent:run scripts/agent/scenarios/palette-motion-probe.ts
 */
import { check, report } from "../checks";
import { session } from "../session";

interface MotionState {
  scrimPresent: boolean;
  scrimOpen: boolean;
  scrimAnimation: string;
  scrimDuration: string;
  frameAnimation: string;
  frameTransform: string;
  inputPresent: boolean;
}

const started = Date.now();
const api = await session();
await api.cdp.send("Page.bringToFront");

const probe = (surface: string, action: string): Promise<unknown> =>
  api.call("frame_probe", { surface, action, ms: 1_500 });

await probe("palette", "open");

const state = await api.cdp.evaluate<MotionState>(`(() => {
  const scrim = document.querySelector('[data-slot="dialog-overlay"].palette-scrim');
  const frame = document.querySelector('[data-palette]');
  const input = document.querySelector('input[aria-controls="command-palette-results"]');
  return {
    scrimPresent: Boolean(scrim),
    scrimOpen: scrim?.getAttribute('data-open') !== null,
    scrimAnimation: scrim ? getComputedStyle(scrim).animationName : '',
    scrimDuration: scrim ? getComputedStyle(scrim).animationDuration : '',
    frameAnimation: frame ? getComputedStyle(frame).animationName : '',
    frameTransform: frame ? getComputedStyle(frame).transform : '',
    inputPresent: Boolean(input),
  };
})()`);

check("palette scrim is present", state.scrimPresent, JSON.stringify(state));
check("palette scrim is in the open state", state.scrimOpen, JSON.stringify(state));
check("palette scrim plays the scrim entrance", state.scrimAnimation === "palette-scrim-in", JSON.stringify(state));
check("palette scrim uses the fast motion token", state.scrimDuration === "0.14s", JSON.stringify(state));
check("palette frame keeps its opacity-only entrance", state.frameAnimation === "palette-in", JSON.stringify(state));
check(
  "palette frame has no spatial transform",
  state.frameTransform === "none" || state.frameTransform === "matrix(1, 0, 0, 1, 0, 0)",
  JSON.stringify(state),
);
check("palette input is available immediately", state.inputPresent, JSON.stringify(state));

await probe("palette", "escape");
const exitAnimation = await api.cdp.evaluate<string>(`(() => {
  const scrim = document.querySelector('[data-slot="dialog-overlay"].palette-scrim');
  return scrim ? getComputedStyle(scrim).animationName : 'absent';
})()`);
check("palette scrim plays the scrim exit", exitAnimation === "palette-scrim-out", exitAnimation);

const closedState = await api.cdp.evaluate<string>(`(() => {
  const scrim = document.querySelector('[data-slot="dialog-overlay"].palette-scrim');
  return scrim ? (scrim.getAttribute('data-closed') !== null ? 'closing' : 'open') : 'absent';
})()`);
check(
  "palette scrim is closing or gone after Escape",
  closedState === "closing" || closedState === "absent",
  closedState,
);

await api.cdp.send("Emulation.setEmulatedMedia", {
  features: [{ name: "prefers-reduced-motion", value: "reduce" }],
});
await probe("palette", "open");
const reduced = await api.cdp.evaluate<{ animation: string; duration: string }>(`(() => {
  const scrim = document.querySelector('[data-slot="dialog-overlay"].palette-scrim');
  return scrim
    ? { animation: getComputedStyle(scrim).animationName, duration: getComputedStyle(scrim).animationDuration }
    : { animation: 'absent', duration: 'absent' };
})()`);
check("reduced motion keeps the opacity entrance", reduced.animation === "palette-scrim-in", JSON.stringify(reduced));
check("reduced motion shortens the fade", reduced.duration === "0.08s", JSON.stringify(reduced));
await api.cdp.send("Emulation.setEmulatedMedia", { features: [] });

process.exitCode = report("palette.motion", Date.now() - started);
