/**
 * Runtime probe for palette entrance motion.
 *
 * Opens the command palette through its existing surface, then asserts that a
 * real animation runs on the scrim and that the palette frame keeps its rows
 * still. Assertions are on observable animation and geometry, not rule names.
 *
 *   bun run agent:run scripts/agent/scenarios/palette-motion-probe.ts
 */
import { check, report } from "../checks";
import { session } from "../session";

interface MotionState {
  scrimAnimations: number;
  scrimDuration: string;
  frameAnimations: number;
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
    scrimAnimations: scrim ? scrim.getAnimations().length : 0,
    scrimDuration: scrim ? getComputedStyle(scrim).animationDuration : '',
    frameAnimations: frame ? frame.getAnimations().length : 0,
    frameTransform: frame ? getComputedStyle(frame).transform : '',
    inputPresent: Boolean(input),
  };
})()`);

check("palette scrim has a running animation", state.scrimAnimations > 0, JSON.stringify(state));
check("palette scrim uses the fast motion token", state.scrimDuration === "0.14s", JSON.stringify(state));
check("palette frame has a running animation", state.frameAnimations > 0, JSON.stringify(state));
check(
  "palette frame has no spatial transform",
  state.frameTransform === "none" || state.frameTransform === "matrix(1, 0, 0, 1, 0, 0)",
  JSON.stringify(state),
);
check("palette input is available immediately", state.inputPresent, JSON.stringify(state));

await probe("palette", "escape");
const closing = await api.cdp.evaluate<{ state: string; animations: number }>(`(() => {
  const scrim = document.querySelector('[data-slot="dialog-overlay"].palette-scrim');
  return scrim
    ? { state: scrim.getAttribute('data-closed') !== null ? 'closing' : 'open', animations: scrim.getAnimations().length }
    : { state: 'absent', animations: 0 };
})()`);
check(
  "palette scrim is closing or gone after Escape",
  closing.state === "closing" || closing.state === "absent",
  JSON.stringify(closing),
);
check(
  "palette exit has an animation unless already gone",
  closing.state === "absent" || closing.animations > 0,
  JSON.stringify(closing),
);

await api.cdp.send("Emulation.setEmulatedMedia", {
  features: [{ name: "prefers-reduced-motion", value: "reduce" }],
});
await probe("palette", "open");
const reduced = await api.cdp.evaluate<{ animations: number; duration: string }>(`(() => {
  const scrim = document.querySelector('[data-slot="dialog-overlay"].palette-scrim');
  return scrim
    ? { animations: scrim.getAnimations().length, duration: getComputedStyle(scrim).animationDuration }
    : { animations: 0, duration: 'absent' };
})()`);
check("reduced motion keeps an animation", reduced.animations > 0, JSON.stringify(reduced));
check("reduced motion shortens the fade", reduced.duration === "0.08s", JSON.stringify(reduced));
await api.cdp.send("Emulation.setEmulatedMedia", { features: [] });

process.exitCode = report("palette.motion", Date.now() - started);
