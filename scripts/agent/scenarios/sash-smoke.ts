import { check, report } from "../checks";
import { session } from "../session";

const started = Date.now();
const api = await session();
// frame_probe waits on real animation frames; a backgrounded window throttles
// them and the evaluation times out.
await api.cdp.send("Page.bringToFront");

// The probe's sash anchor only exists once a split is present.
await api.call("frame_probe", {
  surface: "sash",
  action: "press:workspace:preset-split",
  budgetMs: 4000,
});

const probe = await api.call("frame_probe", {
  surface: "sash",
  action: "drag:12:6",
  budgetMs: 4000,
});

const steps = (probe.steps ?? []) as Array<{
  dragShield: boolean;
  invokes?: Array<{ name: string; ms: number }>;
  commits: number | null;
  syncCommits: number | null;
}>;

check("sash drag drives frames", steps.length >= 10, `steps=${steps.length}`);
check(
  "drag shield held during pointer moves",
  steps.slice(0, -1).every((s) => s.dragShield === true),
  JSON.stringify(steps.map((s) => s.dragShield)),
);
// The drag action emits one frame per move and releases the pointer after the
// last frame, so release is sampled by the next probe window, not by `steps`.
const after = await api.call("frame_probe", {
  surface: "sash",
  action: "press:workspace:preset-split",
  budgetMs: 4000,
});
check(
  "drag shield released after pointer up",
  (after.steps ?? []).every((s) => s.dragShield === false),
  JSON.stringify((after.steps ?? []).map((s) => s.dragShield)),
);
check(
  "no IPC writes during pointer moves",
  steps.slice(0, -1).every((s) => (s.invokes?.length ?? 0) === 0),
  JSON.stringify(steps.map((s) => s.invokes?.length ?? 0)),
);

const moveCommits = steps.slice(0, -1).map((s) => s.commits ?? 0);
check(
  "no React commits per pointer move",
  moveCommits.every((n) => n === 0),
  JSON.stringify(moveCommits),
);

process.exitCode = report("sash.smoke", Date.now() - started);
