import type { VaultChangeBatch } from "@workspace/platform";
import type {
  BootStageEvent,
  IndexingCompletePayload,
} from "../../features/vault/types";

export interface VaultChangeBatchView extends VaultChangeBatch {
  paths: Set<string>;
}

export interface VaultChangeOwner {
  readonly id: string;
  apply(batch: VaultChangeBatchView): void;
  reset(): void;
  revalidate(): void;
}

export interface VaultRevisionSnapshot {
  generation: number;
  revision: number;
}

export interface VaultChangeIngressDeps {
  listen<T>(topic: string, handler: (payload: T) => void): Promise<() => void>;
  onChange(batch: VaultChangeBatchView): void;
  onStage(payload: BootStageEvent): void;
  onIndexingComplete(payload: IndexingCompletePayload): void;
}

export interface VaultChangeIngress {
  registerOwner(owner: VaultChangeOwner): () => void;
  injectBatch(batch: VaultChangeBatch): void;
  reconcile(snapshot: VaultRevisionSnapshot): void;
  listen(): Promise<() => void>;
  dispose(): void;
}

export function createVaultChangeIngress(
  deps: VaultChangeIngressDeps,
): VaultChangeIngress {
  const owners = new Map<string, VaultChangeOwner>();
  let ready = false;
  let buffered: Array<() => void> = [];
  let stopListening: (() => void) | null = null;
  let generation: number | null = null;
  let stagedGeneration: number | null = null;
  let revision = 0;

  function forEachOwner(
    verb: "apply" | "reset" | "revalidate",
    call: (owner: VaultChangeOwner) => void,
  ): void {
    for (const owner of owners.values()) {
      try {
        call(owner);
      } catch (err) {
        console.error(`[vaultChangeIngress] ${owner.id}.${verb} failed:`, err);
      }
    }
  }

  function dispatch(verb: "apply", batch: VaultChangeBatchView): void;
  function dispatch(verb: "reset" | "revalidate"): void;
  function dispatch(
    verb: "apply" | "reset" | "revalidate",
    batch?: VaultChangeBatchView,
  ): void {
    if (verb === "apply" && batch) {
      forEachOwner(verb, (owner) => owner.apply(batch));
    } else if (verb === "reset") {
      forEachOwner(verb, (owner) => owner.reset());
    } else {
      forEachOwner(verb, (owner) => owner.revalidate());
    }
  }

  function acceptBatch(raw: VaultChangeBatch): void {
    const batch: VaultChangeBatchView = {
      ...raw,
      paths: new Set(raw.changes.map((change) => change.path)),
    };

    if (generation === null) {
      generation = batch.generation;
    } else if (batch.generation > generation) {
      generation = batch.generation;
      revision = 0;
      dispatch("reset");
    } else if (batch.generation < generation) {
      return;
    }

    if (batch.revision <= revision) return;
    revision = batch.revision;
    dispatch("apply", batch);
    deps.onChange(batch);
  }

  function acceptStage(payload: BootStageEvent): void {
    if (stagedGeneration === payload.generation) return;
    stagedGeneration = payload.generation;
    if (generation === payload.generation) return;
    if (generation !== null && payload.generation < generation) return;
    generation = payload.generation;
    revision = 0;
    dispatch("reset");
    deps.onStage(payload);
  }

  function enqueue(action: () => void): void {
    if (ready) action();
    else buffered.push(action);
  }

  return {
    registerOwner(owner) {
      if (owners.has(owner.id)) return () => {};
      owners.set(owner.id, owner);
      return () => {
        if (owners.get(owner.id) === owner) owners.delete(owner.id);
      };
    },

    injectBatch(batch) {
      enqueue(() => acceptBatch(batch));
    },

    reconcile(snapshot) {
      if (generation !== null && snapshot.generation < generation) return;
      if (generation !== snapshot.generation) {
        generation = snapshot.generation;
        revision = 0;
        dispatch("reset");
      }
      if (snapshot.revision > revision) {
        revision = snapshot.revision;
        dispatch("revalidate");
      }
    },

    async listen() {
      const installations = await Promise.all([
        deps.listen<VaultChangeBatch>(
          "vault://batch-file-changed",
          (payload) => enqueue(() => acceptBatch(payload)),
        ),
        deps.listen<BootStageEvent>("vault::stage", (payload) =>
          enqueue(() => acceptStage(payload)),
        ),
        deps.listen<IndexingCompletePayload>(
          "vault://indexing-complete",
          (payload) =>
            enqueue(() => {
              dispatch("revalidate");
              deps.onIndexingComplete(payload);
            }),
        ),
      ]);
      stopListening = () => {
        for (const off of installations) off();
        stopListening = null;
      };
      ready = true;
      const pending = buffered;
      buffered = [];
      for (const action of pending) action();

      return () => {
        if (stopListening) stopListening();
        ready = false;
        buffered = [];
        generation = null;
        stagedGeneration = null;
        revision = 0;
      };
    },

    dispose() {
      if (stopListening) stopListening();
      owners.clear();
      buffered = [];
      ready = false;
      generation = null;
      stagedGeneration = null;
      revision = 0;
    },
  };
}
