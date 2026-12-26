export interface GraphLeafHandle {
  startProgression: () => void;
  startRadialProgression: () => void;
}

export interface GraphSessionTransport {
  open(args: Record<string, unknown>): Promise<Uint8Array>;
  step(args: Record<string, unknown>): Promise<Uint8Array>;
  close(sessionId: string): Promise<boolean>;
}

export type GraphSessionCallResult<T> =
  | { readonly ok: true; readonly stale: false; readonly value: T }
  | { readonly ok: false; readonly stale: true };

const noopTransport: GraphSessionTransport = Object.freeze({
  open: async () => new Uint8Array(0),
  step: async () => new Uint8Array(0),
  close: async () => false,
});

/**
 * Vault-scoped owner for native graph session IDs, stale-response fencing,
 * deterministic leaf/vault cleanup, and graph leaf presentation handles.
 * Contains zero module-level mutable state.
 */
export class GraphSessionService {
  private readonly transport: GraphSessionTransport;
  private readonly activeSessions = new Set<string>();
  private readonly leafToSession = new Map<string, string>();
  private readonly leafHandles = new Map<string, GraphLeafHandle>();
  private generation = 0;
  private nextSessionSeq = 0;
  private disposed = false;

  constructor(transport: GraphSessionTransport = noopTransport) {
    this.transport = transport;
  }

  get activeSessionCount(): number {
    return this.activeSessions.size;
  }

  get leafCount(): number {
    return this.leafHandles.size;
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  createSession(leafId: string): string {
    if (this.disposed) {
      return `graph-session-disposed-${++this.nextSessionSeq}`;
    }
    const existing = this.leafToSession.get(leafId);
    if (existing) {
      void this.close(existing);
    }
    const sessionId = `graph-session-${this.generation}-${++this.nextSessionSeq}`;
    this.activeSessions.add(sessionId);
    this.leafToSession.set(leafId, sessionId);
    return sessionId;
  }

  getSessionId(leafId: string): string | undefined {
    return this.leafToSession.get(leafId);
  }

  getActiveSessionIds(): string[] {
    return Array.from(this.activeSessions);
  }

  isSessionActive(sessionId: string): boolean {
    return !this.disposed && this.activeSessions.has(sessionId);
  }

  async open(
    sessionId: string,
    args: Record<string, unknown>,
  ): Promise<GraphSessionCallResult<Uint8Array>> {
    if (!this.isSessionActive(sessionId)) {
      return { ok: false, stale: true };
    }
    const gen = this.generation;
    let value: Uint8Array;
    try {
      value = await this.transport.open({ ...args, sessionId });
    } catch (error) {
      if (
        this.disposed ||
        this.generation !== gen ||
        !this.activeSessions.has(sessionId)
      ) {
        return { ok: false, stale: true };
      }
      throw error;
    }
    if (
      this.disposed ||
      this.generation !== gen ||
      !this.activeSessions.has(sessionId)
    ) {
      return { ok: false, stale: true };
    }
    return { ok: true, stale: false, value };
  }

  async step(
    sessionId: string,
    args: Record<string, unknown>,
  ): Promise<GraphSessionCallResult<Uint8Array>> {
    if (!this.isSessionActive(sessionId)) {
      return { ok: false, stale: true };
    }
    const gen = this.generation;
    let value: Uint8Array;
    try {
      value = await this.transport.step({ ...args, sessionId });
    } catch (error) {
      if (
        this.disposed ||
        this.generation !== gen ||
        !this.activeSessions.has(sessionId)
      ) {
        return { ok: false, stale: true };
      }
      throw error;
    }
    if (
      this.disposed ||
      this.generation !== gen ||
      !this.activeSessions.has(sessionId)
    ) {
      return { ok: false, stale: true };
    }
    return { ok: true, stale: false, value };
  }

  close(sessionId: string): Promise<boolean> {
    if (!this.activeSessions.delete(sessionId)) {
      return Promise.resolve(false);
    }
    for (const [leafId, mapped] of this.leafToSession.entries()) {
      if (mapped === sessionId) {
        this.leafToSession.delete(leafId);
      }
    }
    return this.transport.close(sessionId).catch(() => false);
  }

  closeLeaf(leafId: string): Promise<boolean> {
    const sessionId = this.leafToSession.get(leafId);
    if (!sessionId) return Promise.resolve(false);
    this.leafToSession.delete(leafId);
    return this.close(sessionId);
  }

  registerLeaf(tabId: string, handle: GraphLeafHandle): { dispose: () => void } {
    if (this.disposed) {
      return { dispose: () => {} };
    }
    this.leafHandles.set(tabId, handle);
    return {
      dispose: () => {
        if (this.leafHandles.get(tabId) === handle) {
          this.leafHandles.delete(tabId);
        }
      },
    };
  }

  getLeafHandle(tabId: string | undefined): GraphLeafHandle | undefined {
    return tabId ? this.leafHandles.get(tabId) : undefined;
  }

  reset(): void {
    this.generation += 1;
    const toClose = Array.from(this.activeSessions);
    this.activeSessions.clear();
    this.leafToSession.clear();
    this.leafHandles.clear();
    for (const sessionId of toClose) {
      void this.transport.close(sessionId).catch(() => false);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.reset();
  }
}
