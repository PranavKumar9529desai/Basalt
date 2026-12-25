/**
 * Bridge between the Tags pane and the vault-scoped tag-records service
 * (ADR-0151): subscribes to snapshot changes and requests a load only while
 * the leaf is visible (the service dedupes clean/in-flight reads).
 */
import { expectSuccess } from "@workspace/platform";
import type {
  TagCountsAppLike,
  TagRecord,
  TagRecordsServiceLike,
} from "../types";

export interface TagRecordsBridgeCallbacks {
  onSnapshot(records: Record<string, TagRecord>): void;
}

export class TagRecordsBridge {
  private service: TagRecordsServiceLike | null = null;
  private records: Record<string, TagRecord> = {};
  private unsubscribe: (() => void) | null = null;

  constructor(
    private readonly getApp: () => TagCountsAppLike | null,
    private readonly isVisible: () => boolean,
    private readonly callbacks: TagRecordsBridgeCallbacks,
  ) {}

  getService(): TagRecordsServiceLike | null {
    return this.service;
  }

  getRecords(): Record<string, TagRecord> {
    return this.records;
  }

  attach(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.service = this.getApp()?.tagRecords ?? null;
    this.records = this.service?.getSnapshot() ?? {};
    this.callbacks.onSnapshot(this.records);
    if (!this.service) return;
    const service = this.service;
    this.unsubscribe = service.subscribe(() => {
      this.records = service.getSnapshot();
      this.callbacks.onSnapshot(this.records);
    });
  }

  load(): void {
    const app = this.getApp();
    if (!this.isVisible() || !app || !this.service) return;
    const service = this.service;
    void service.load(() =>
      app.endpoints.queries.get_tag_records().then(expectSuccess),
    );
  }

  detach(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.service = null;
  }
}
