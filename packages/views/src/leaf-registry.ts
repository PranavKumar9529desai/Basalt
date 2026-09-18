import type { LeafDescriptor } from "./leaf-types";

/**
 * LeafRegistry — same pattern as ViewRegistry/CommandService: providers
 * register by string key, the pane resolver looks up by the tab's
 * `leafType`.
 */
export class LeafRegistry {
  private leaves = new Map<string, LeafDescriptor>();

  register(leaf: LeafDescriptor): void {
    if (this.leaves.has(leaf.type)) {
      console.warn(`Leaf "${leaf.type}" is already registered. Overwriting.`);
    }
    this.leaves.set(leaf.type, leaf);
  }

  unregister(type: string): void {
    this.leaves.delete(type);
  }

  /** Unregister all leaves registered by a specific plugin (ADR-057). */
  unregisterPluginLeaves(pluginId: string): void {
    for (const [type, leaf] of this.leaves.entries()) {
      if (leaf.pluginId === pluginId) {
        this.leaves.delete(type);
      }
    }
  }

  get(type: string): LeafDescriptor | undefined {
    return this.leaves.get(type);
  }

  /** Resolve a file path to a registered leaf type via extension (longest extension match wins). */
  leafTypeForPath(path: string): string | null {
    const lower = path.toLowerCase();
    let bestMatch: { type: string; len: number } | null = null;
    for (const leaf of this.leaves.values()) {
      for (const ext of leaf.extensions) {
        if (lower.endsWith(ext.toLowerCase())) {
          if (!bestMatch || ext.length > bestMatch.len) {
            bestMatch = { type: leaf.type, len: ext.length };
          }
        }
      }
    }
    return bestMatch ? bestMatch.type : null;
  }

  getAll(): LeafDescriptor[] {
    return [...this.leaves.values()];
  }
}

export const leafRegistry = new LeafRegistry();
