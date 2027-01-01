/** Payload contracts shared by the page-side probe and its CDP half. */
import type {
  AnimationRecord,
  DragGhostRecord,
  DragShieldRecord,
  DropIndicatorRecord,
  MotionBox,
} from "./motionEvidence";

/** One sampled row of a reflow frame, in viewport coordinates. */
export interface ReflowRowFrame {
  key: string;
  x: number;
  y: number;
  animations: number;
}

/** One animation frame's row geometry and WAAPI activity during a probe window. */
export interface ReflowFrame {
  t: number;
  rows: ReflowRowFrame[];
  activeAnimations: number;
  animationRecords?: AnimationRecord[];
  dragGhosts?: DragGhostRecord[];
  dropIndicators?: DropIndicatorRecord[];
  dragShield?: DragShieldRecord;
}

/** One keystroke/step of an action, with the signatures a flash shows up in. */
export interface ProbeStep {
  action: string;
  /** Value length after the step; the text itself stays out of the payload. */
  valueLength: number | null;
  /** ms from the DOM mutation to the frame that painted it. */
  ms: number;
  /** React commits during this step (null when the hook is absent). */
  commits: number | null;
  /** Component mounts during this step (null when the hook is absent). */
  mounts: number | null;
  /** Stable id of the input DOM node; a change means the input was replaced. */
  inputId: number | null;
  /** Scroll container width — a scrollbar appearing shifts this. */
  listClientWidth: number | null;
  listClientHeight: number | null;
  listScrollHeight: number | null;
  listTop: number | null;
  listScrollTop: number | null;
  /** Top edge of the first rows; a height/row shift moves these. */
  rowTops: number[];
  /** Row identity keys, so a reorder is distinguishable from a repaint. */
  rowKeys: string[];
  /** Number of rows currently in the scroll container. */
  rowCount: number | null;
  /** WAAPI animations running on the surface's rows at this step. */
  activeAnimations: number;
  /** WAAPI animations on each of the first sampled rows. */
  rowAnimations: number[];
  /** Present while a pointer drag holds the one shared drag shield. */
  dragShield: boolean;
  dragShieldBox?: MotionBox | null;
  /** WAAPI/CSS animation records observed on the surface at this step. */
  animationRecords?: AnimationRecord[];
  dragGhosts?: DragGhostRecord[];
  dropIndicators?: DropIndicatorRecord[];
  /** Commits already visible one frame after the mutation (the sync re-render). */
  syncCommits: number | null;
  /** Row tops one frame after the mutation; async work shows up later. */
  syncRowTops: number[];
  syncListClientWidth: number | null;
  syncInputId: number | null;
  /** ms from mutation to the first painted frame. */
  syncMs: number;
  /** Workspace tabs probe: synchronous layout reads during activation. */
  layoutReads?: number;
  /** Workspace tabs probe: workspace nodes mutated during activation. */
  mutatedNodes?: number;
  /** Workspace tabs probe: mutations outside the old/new headers and leaves. */
  foreignMutations?: number;
  /** Workspace tabs probe: React commits observed by the first following frame. */
  activationCommits?: number | null;
}

export interface TabsActivationSample {
  index: number;
  ms: number;
  gapMs: number | null;
  layoutReads: number;
  mutatedNodes: number;
  foreignMutations: number;
  foreignTargets?: string[];
  activationCommits: number | null;
}

export interface TabsProbeSummary {
  switches: number;
  warmup: number;
  layoutReads: number;
  layoutReadStacks: string[];
  mutatedNodes: number;
  foreignMutations: number;
  foreignTargets: string[];
  maxActivationCommits: number | null;
  samples: TabsActivationSample[];
}

/** One DOM mutation contract entry, collapsed by target, kind, attribute and delta. */
export interface MutationEntrySummary {
  target: string;
  kind: "attribute" | "child-list";
  attribute?: string;
  delta: string;
  count: number;
}

export interface LayoutShiftSummary {
  count: number;
  totalValue: number;
  entries: {
    startMs: number;
    value: number;
    hadRecentInput: boolean;
    sources: { node: string; from: string; to: string }[];
  }[];
  truncated: boolean;
}

export interface LongFrameSummary {
  count: number;
  maxDurationMs: number;
  blockingMs: number;
  styleAndLayoutMs: number;
  scripts: {
    name: string;
    invoker: string;
    url: string;
    durationMs: number;
    forcedStyleAndLayoutMs: number;
    count: number;
  }[];
  truncated: boolean;
}

/** Surface-agnostic evidence collected for every probe window. */
export interface ObservationSummary {
  layoutReads: {
    count: number;
    kinds: Record<string, number>;
    stacks: string[];
  };
  mutations: {
    total: number;
    entries: MutationEntrySummary[];
    truncated: boolean;
  };
  layoutShifts: LayoutShiftSummary;
  longAnimationFrames: LongFrameSummary;
}

export interface ProbeRun {
  surface: string;
  /** Frame-to-frame gaps in ms, in order. */
  gaps: number[];
  /** Number of rAF callbacks observed; zero/one means no frame interval exists. */
  rafSamples: number;
  /** `window.basalt` IPC calls during the window. */
  invokeCount: number;
  /** Per-call timeline: command name and wall ms. Bounded to the slowest 40. */
  invokes: { name: string; ms: number }[];
  steps: ProbeStep[];
  react: {
    commits: number;
    mounts: number;
    truncated: boolean;
    durations: boolean;
    names: { name: string; commits: number; mounts: number; maxActualDuration: number }[];
  } | null;
  /** Distinct input nodes observed; more than one means the input was replaced. */
  inputIds: number[];
  /** One row-position/animation sample per frame for the whole window. */
  reflowTrace: ReflowFrame[];
  /** Surface-agnostic layout-read, mutation, shift and long-frame evidence. */
  observe: ObservationSummary;
  /** Workspace tab-activation evidence for the `tabs` surface. */
  tabs: TabsProbeSummary | null;
  /** Final drag/ghost geometry and animation records for the window. */
  motion?: {
    animations: AnimationRecord[];
    dragGhosts: DragGhostRecord[];
    dropIndicators: DropIndicatorRecord[];
    dragShield: DragShieldRecord;
  };
}
