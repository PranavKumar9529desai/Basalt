import { Emitter, type Event } from "@workspace/utils";

export interface LeafHistorySnapshot<T> {
  entries: T[];
  index: number;
}

/**
 * One leaf's own back/forward stack. The stack lives on the leaf instance, so
 * it survives the leaf being reparented between panes and docks (ADR-0139).
 */
export class LeafHistory<T = Record<string, unknown>> {
  private entries: T[] = [];
  private position = -1;
  private readonly changeEmitter = new Emitter<void>();

  readonly onDidChange: Event<void> = this.changeEmitter.event;

  get current(): T | undefined {
    return this.position >= 0 ? this.entries[this.position] : undefined;
  }

  get index(): number {
    return this.position;
  }

  get length(): number {
    return this.entries.length;
  }

  canGoBack(): boolean {
    return this.position > 0;
  }

  canGoForward(): boolean {
    return this.position >= 0 && this.position < this.entries.length - 1;
  }

  push(entry: T): void {
    this.entries.length = this.position + 1;
    this.entries.push(entry);
    this.position = this.entries.length - 1;
    this.changeEmitter.fire();
  }

  /** Seed the first entry when the stack is still empty (hydration). */
  seed(entry: T): void {
    if (this.entries.length === 0) this.push(entry);
  }

  replaceCurrent(entry: T): void {
    if (this.position < 0) {
      this.push(entry);
      return;
    }
    this.entries[this.position] = entry;
    this.changeEmitter.fire();
  }

  back(): T | undefined {
    if (!this.canGoBack()) return this.current;
    this.position -= 1;
    this.changeEmitter.fire();
    return this.current;
  }

  forward(): T | undefined {
    if (!this.canGoForward()) return this.current;
    this.position += 1;
    this.changeEmitter.fire();
    return this.current;
  }

  goTo(index: number): T | undefined {
    if (index < 0 || index >= this.entries.length || index === this.position) {
      return this.current;
    }
    this.position = index;
    this.changeEmitter.fire();
    return this.current;
  }

  clear(): void {
    this.entries = [];
    this.position = -1;
    this.changeEmitter.fire();
  }

  serialize(): LeafHistorySnapshot<T> {
    return { entries: [...this.entries], index: this.position };
  }

  restore(snapshot: LeafHistorySnapshot<T>): void {
    this.entries = [...snapshot.entries];
    const max = this.entries.length - 1;
    this.position = Math.min(Math.max(snapshot.index, -1), max);
    this.changeEmitter.fire();
  }

  static deserialize<T>(value: unknown): LeafHistory<T> | null {
    if (!value || typeof value !== "object") return null;
    const record = value as { entries?: unknown; index?: unknown };
    if (!Array.isArray(record.entries)) return null;
    const history = new LeafHistory<T>();
    history.restore({
      entries: record.entries as T[],
      index: typeof record.index === "number" ? record.index : -1,
    });
    return history;
  }

  dispose(): void {
    this.changeEmitter.dispose();
  }
}
