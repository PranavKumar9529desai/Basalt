import { getAppRuntime } from "../../actions/appRuntimeRef";
import { tabsOfLeaf } from "../../actions/workspaceLeaves";
import { nextFrame } from "./probe-timing";
import type {
  ProbeStep,
  TabsActivationSample,
  TabsProbeSummary,
} from "./probe-types";

export interface TabsProbeDeps {
  clearGaps(): void;
  getGapCount(): number;
  getGaps(start: number): number[];
  getReactCommits(): number | null;
}

function recordLayoutRead(kind: string, stacks: string[]): void {
  if (stacks.length >= 5) return;
  const stack = new Error().stack?.split("\n").slice(2, 5).join(" | ") ?? "";
  stacks.push(`${kind}: ${stack}`);
}

function installLayoutReadProbe(state: {
  counting: boolean;
  reads: number;
  stacks: string[];
}): () => void {
  const originalRect = Element.prototype.getBoundingClientRect;
  const originalStyle = window.getComputedStyle;
  Element.prototype.getBoundingClientRect = function patchedRect(
    this: Element,
  ): DOMRect {
    if (state.counting) {
      state.reads += 1;
      recordLayoutRead("getBoundingClientRect", state.stacks);
    }
    return originalRect.call(this);
  };
  window.getComputedStyle = function patchedStyle(
    element: Element,
    pseudoElement?: string | null,
  ): CSSStyleDeclaration {
    if (state.counting) {
      state.reads += 1;
      recordLayoutRead("getComputedStyle", state.stacks);
    }
    return originalStyle.call(window, element, pseudoElement);
  };
  return () => {
    Element.prototype.getBoundingClientRect = originalRect;
    window.getComputedStyle = originalStyle;
  };
}

function tabActivationStep(
  label: string,
  sample: TabsActivationSample,
): ProbeStep {
  return {
    action: label,
    valueLength: null,
    ms: sample.ms,
    commits: sample.activationCommits,
    mounts: null,
    inputId: null,
    listClientWidth: null,
    listClientHeight: null,
    listScrollHeight: null,
    listTop: null,
    listScrollTop: null,
    rowTops: [],
    rowKeys: [],
    rowCount: null,
    activeAnimations: 0,
    rowAnimations: [],
    dragShield: false,
    syncCommits: sample.activationCommits,
    syncRowTops: [],
    syncListClientWidth: null,
    syncInputId: null,
    syncMs: sample.ms,
    layoutReads: sample.layoutReads,
    mutatedNodes: sample.mutatedNodes,
    foreignMutations: sample.foreignMutations,
    activationCommits: sample.activationCommits,
  };
}

export class TabsProbe {
  private summary: TabsProbeSummary | null = null;
  private restoreLayoutProbe: (() => void) | null = null;
  private stacks: string[] = [];
  private state: {
    counting: boolean;
    reads: number;
    stacks: string[];
  } | null = null;

  constructor(private readonly deps: TabsProbeDeps) {}

  begin(surface: string): void {
    this.summary = null;
    this.stacks = [];
    this.restoreLayoutProbe?.();
    this.restoreLayoutProbe = null;
    if (surface === "tabs") {
      const state = { counting: false, reads: 0, stacks: this.stacks };
      this.state = state;
      this.restoreLayoutProbe = installLayoutReadProbe(state);
    } else {
      this.state = null;
    }
  }

  async activate(): Promise<ProbeStep[]> {
    const runtime = getAppRuntime();
    const workspace = runtime?.workspace;
    if (!workspace) {
      throw new Error("frame_probe tabs requires a live workspace runtime");
    }
    const active = workspace.activeLeaf;
    let pane = active ? tabsOfLeaf(active) : null;
    if (!pane || pane.leaves.length < 2) {
      let candidate: ReturnType<typeof tabsOfLeaf> = null;
      workspace.iterateTabs((tabs) => {
        if (!candidate && tabs.leaves.length >= 2) candidate = tabs;
        return true;
      });
      pane = candidate;
    }
    if (!pane || pane.leaves.length < 2) {
      throw new Error(
        "frame_probe tabs needs two open tabs in a pane; open two files first",
      );
    }
    const markdownLeaves = pane.leaves.filter(
      (leaf) => leaf.viewType === "markdown",
    );
    const targets = (
      markdownLeaves.length >= 2 ? markdownLeaves : pane.leaves
    ).slice(0, 2) as [typeof pane.leaves[number], typeof pane.leaves[number]];
    const switches = 20;
    const intervalMs = 200;
    pane.activateLeaf(targets[0]);
    await nextFrame();
    pane.activateLeaf(targets[1]);
    await nextFrame();
    this.deps.clearGaps();

    const samples: TabsActivationSample[] = [];
    const steps: ProbeStep[] = [];
    const foreignTargets: string[] = [];
    const state = this.state;
    let nextAt = performance.now() + intervalMs;
    for (let index = 0; index < switches; index += 1) {
      const waitMs = nextAt - performance.now();
      if (waitMs > 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, waitMs));
      }
      nextAt += intervalMs;
      const target = targets[index % 2]!;
      const previousLeaf = workspace.activeLeaf;
      const allowed = new Set<Element>();
      if (previousLeaf) {
        allowed.add(previousLeaf.tabHeaderEl);
        allowed.add(previousLeaf.containerEl);
      }
      allowed.add(target.tabHeaderEl);
      allowed.add(target.containerEl);
      const observer = new MutationObserver(() => {});
      observer.observe(workspace.containerEl, {
        attributes: true,
        childList: true,
        subtree: true,
      });
      observer.takeRecords();
      const gapStart = this.deps.getGapCount();
      const commitsBefore = this.deps.getReactCommits();
      const readsBefore = state ? state.reads : 0;
      const started = performance.now();
      if (state) state.counting = true;
      try {
        pane.activateLeaf(target);
      } finally {
        if (state) state.counting = false;
      }
      const reads = state ? state.reads - readsBefore : 0;
      const records = observer.takeRecords();
      observer.disconnect();
      let mutatedNodes = 0;
      let foreignMutations = 0;
      const sampleForeign: string[] = [];
      for (const record of records) {
        mutatedNodes += 1;
        if (!allowed.has(record.target as Element)) {
          foreignMutations += 1;
          const target = record.target as Element;
          const text = `${target.tagName}.${target.className} ${record.type} ${record.attributeName ?? ""}`;
          sampleForeign.push(text);
          if (foreignTargets.length < 10) foreignTargets.push(text);
        }
      }
      await nextFrame();
      const commitsAfter = this.deps.getReactCommits();
      const activationCommits =
        commitsBefore !== null && commitsAfter !== null
          ? commitsAfter - commitsBefore
          : null;
      const ms = Math.round((performance.now() - started) * 10) / 10;
      const frameGaps = this.deps.getGaps(gapStart);
      const sample: TabsActivationSample = {
        index,
        ms,
        gapMs: frameGaps.length > 0 ? Math.max(...frameGaps) : null,
        layoutReads: reads,
        mutatedNodes,
        foreignMutations,
        foreignTargets: sampleForeign,
        activationCommits,
      };
      samples.push(sample);
      steps.push(tabActivationStep(`activate:${target.id}`, sample));
    }
    const commitSamples = samples
      .map((sample) => sample.activationCommits)
      .filter((value): value is number => value !== null);
    this.summary = {
      switches,
      warmup: 2,
      layoutReads: samples.reduce((sum, sample) => sum + sample.layoutReads, 0),
      layoutReadStacks: [...this.stacks],
      mutatedNodes: samples.reduce((sum, sample) => sum + sample.mutatedNodes, 0),
      foreignMutations: samples.reduce(
        (sum, sample) => sum + sample.foreignMutations,
        0,
      ),
      foreignTargets,
      maxActivationCommits:
        commitSamples.length > 0 ? Math.max(...commitSamples) : null,
      samples,
    };
    return steps;
  }

  finish(): TabsProbeSummary | null {
    this.restoreLayoutProbe?.();
    this.restoreLayoutProbe = null;
    if (this.state) this.state.counting = false;
    return this.summary;
  }
}
