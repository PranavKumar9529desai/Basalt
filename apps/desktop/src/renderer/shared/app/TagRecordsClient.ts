import { expectSuccess, type EndpointTables } from "@workspace/platform";
import { TagRecordsController } from "../../features/tags/runtime";

/**
 * Vault-scoped tag-records client bound to the active `App` endpoints.
 * Delegates all snapshot, signal, single-flight, optimistic-write, and
 * generation-fencing state to `TagRecordsController` (no duplicated logic).
 */
export class TagRecordsClient extends TagRecordsController {
  private readonly endpoints: EndpointTables;

  constructor(endpoints: EndpointTables) {
    super(() => ({
      setTagRecord: (args) =>
        this.endpoints.queries.set_tag_record(args).then(expectSuccess),
    }));
    this.endpoints = endpoints;
  }

  /** Load tag records from the active vault's `get_tag_records` endpoint. */
  loadFromVault(): Promise<void> {
    return this.load(() =>
      this.endpoints.queries.get_tag_records().then(expectSuccess),
    );
  }
}
