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
  layoutReadCount(): number;
  layoutReadStacks(fromIndex: number): string[];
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
  private stacks: string[] = [];

  constructor(private readonly deps: TabsProbeDeps) {}

  begin(): void {
    this.summary = null;
    this.stacks = [];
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
      const readsBefore = this.deps.layoutReadCount();
      const started = performance.now();
      pane.activateLeaf(target);
      const reads = this.deps.layoutReadCount() - readsBefore;
      if (reads > 0 && this.stacks.length < 5) {
        for (const stack of this.deps.layoutReadStacks(readsBefore)) {
          if (this.stacks.length >= 5) break;
          this.stacks.push(stack);
        }
      }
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
    return this.summary;
  }
}
