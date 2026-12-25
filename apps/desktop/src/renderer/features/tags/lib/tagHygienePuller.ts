/**
 * Footer hygiene pull for the Tags pane (ADR-0139 / ADR-0151): one read per
 * visible counts revision, fenced against stale responses and reset while
 * hidden so the reveal refetches.
 */
import {
  expectSuccess,
  type TransportOutcome,
} from "@workspace/platform";

export interface TagHygiene {
  readonly tags: number;
  readonly singletons: number;
  readonly untagged?: number;
}

export class TagHygienePuller {
  private token = 0;
  private lastKey: string | null = null;
  private disposed = false;

  constructor(
    private readonly query: () => Promise<TransportOutcome<TagHygiene>>,
    private readonly onResult: (hygiene: TagHygiene) => void,
  ) {}

  pull(revision: number): void {
    if (this.disposed) return;
    const key = String(revision);
    if (this.lastKey === key) return;
    this.lastKey = key;
    const token = ++this.token;
    let pending: Promise<TransportOutcome<TagHygiene>>;
    try {
      pending = this.query();
    } catch {
      return;
    }
    void pending
      .then(expectSuccess)
      .then((result) => {
        if (this.disposed || token !== this.token) return;
        const hygiene: TagHygiene = {
          tags: Number(result.tags),
          singletons: Number(result.singletons),
          untagged:
            typeof result.untagged === "number"
              ? Number(result.untagged)
              : undefined,
        };
        this.onResult(hygiene);
      })
      .catch(() => undefined);
  }

  reset(): void {
    this.token += 1;
    this.lastKey = null;
  }

  dispose(): void {
    this.disposed = true;
    this.token += 1;
  }
}
