import { DisposableStore } from "@workspace/utils";
import { expectSuccess, listen, queries } from "@workspace/platform";
import type { AppEventHandler, EventPayloadMap, EventTopic } from "./types";
import type { IndexingProgressPayload } from "../../features/vault/types";
import {
  createVaultChangeIngress,
  type VaultChangeIngress,
} from "./vaultChangeIngress";
import { registerVaultOwners } from "./vaultOwners";
import { useIndexingStore } from "../../features/vault";
import { flushBeforeQuit } from "../actions/quitFlush";

export class AppEventBridge {
  private static instance: AppEventBridge | null = null;

  private activeVaultPath: string | null = null;
  private initialized = false;

  private subscribers = new Map<EventTopic, Set<(payload: unknown) => void>>();
  private disposables = new DisposableStore();
  private ingress: VaultChangeIngress | null = null;
  private unregisterOwners: (() => void) | null = null;

  static getInstance(): AppEventBridge {
    if (!AppEventBridge.instance) {
      AppEventBridge.instance = new AppEventBridge();
    }
    return AppEventBridge.instance;
  }

  async init(vaultPath: string | null): Promise<void> {
    if (this.initialized) {
      this.setSession(vaultPath);
      return;
    }
    this.initialized = true;
    this.setSession(vaultPath);

    const ingress = createVaultChangeIngress({
      listen,
      onChange: (batch) => this.emit("vault:changed", batch),
      onStage: (payload) => this.emit("vault:stage", payload),
      onIndexingComplete: (payload) =>
        this.emit("vault:indexing-complete", payload),
    });
    this.ingress = ingress;
    this.unregisterOwners = registerVaultOwners(ingress);
    this.disposables.add(await ingress.listen());

    this.disposables.add(
      await listen<void>("app://request-close", () => {
        void flushBeforeQuit();
      }),
    );

    this.disposables.add(
      await listen<IndexingProgressPayload>(
        "vault://indexing-progress",
        (payload) => {
          useIndexingStore.getState().setProgress(payload);
          this.emit("vault:indexing-progress", payload);
        },
      ),
    );

    this.subscribe("app:focus", () => {
      void this.pullVaultRevision();
    });
    if (typeof document !== "undefined") {
      const onVisibilityChange = () => {
        if (document.visibilityState === "visible") {
          void this.pullVaultRevision();
        }
      };
      document.addEventListener("visibilitychange", onVisibilityChange);
      this.disposables.add(() =>
        document.removeEventListener("visibilitychange", onVisibilityChange),
      );
      const onFocus = () => {
        void this.pullVaultRevision();
      };
      window.addEventListener("focus", onFocus);
      this.disposables.add(() => window.removeEventListener("focus", onFocus));
    }
  }

  get sessionVaultPath(): string | null {
    return this.activeVaultPath;
  }

  setSession(vaultPath: string | null): void {
    this.activeVaultPath = vaultPath;
  }

  subscribe<T extends EventTopic>(
    topic: T,
    handler: AppEventHandler<T>,
  ): () => void {
    let set = this.subscribers.get(topic);
    if (!set) {
      set = new Set();
      this.subscribers.set(topic, set);
    }
    const rawHandler = handler as (payload: unknown) => void;
    set.add(rawHandler);

    return () => {
      set?.delete(rawHandler);
    };
  }

  emit<T extends EventTopic>(topic: T, payload: EventPayloadMap[T]): void {
    const set = this.subscribers.get(topic);
    if (!set || set.size === 0) return;
    for (const handler of set) {
      try {
        handler(payload);
      } catch (err) {
        console.error(`[AppEventBridge] handler error on ${topic}:`, err);
      }
    }
  }

  destroy(): void {
    if (this.unregisterOwners) this.unregisterOwners();
    this.unregisterOwners = null;
    if (this.ingress) this.ingress.dispose();
    this.ingress = null;
    this.disposables.dispose();
    this.subscribers.clear();
    this.activeVaultPath = null;
    this.initialized = false;
  }

  private async pullVaultRevision(): Promise<void> {
    try {
      const host = await queries.get_vault_revision().then(expectSuccess);
      if (!this.initialized || !this.ingress) return;
      this.ingress.reconcile({
        generation: Number(host.generation),
        revision: Number(host.revision),
      });
    } catch (err) {
      console.error("[AppEventBridge] get_vault_revision failed:", err);
    }
  }
}

export const appEventBridge = AppEventBridge.getInstance();
