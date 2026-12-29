import type {
  AppHub,
  DocumentAuthority,
  HostUpdateController,
  ViewStateRegistry,
} from "@workspace/app-api";
import type {
  DirectTransport,
  EndpointTables,
} from "@workspace/platform";
import type { EventBus } from "./EventBus";
import type { GraphClient } from "./GraphClient";
import type { RecentsModel as RecentsClient } from "./recents";
import type { PluginHostClient } from "./PluginHostClient";
import type { SearchClient } from "./SearchClient";
import type { SettingsClient } from "./SettingsClient";
import type { TagRecordsClient } from "./TagRecordsClient";
import type { EditorControllersLike } from "./types";
import type { VaultClient } from "./VaultClient";
import type { ViewRegistry } from "./ViewRegistry";
import type { VaultPresentation } from "./vaultPresentation";
import type { HostPresentation } from "./hostPresentation";

export interface App extends AppHub {
  readonly events: EventBus;
  readonly recents: RecentsClient;
  readonly directTransport: DirectTransport;
  readonly endpoints: EndpointTables;
  readonly vault: VaultClient;
  readonly views: ViewRegistry;
  readonly documentAuthority: DocumentAuthority;
  readonly viewStates: ViewStateRegistry;
  readonly settings: SettingsClient;
  readonly plugins: PluginHostClient;
  readonly graphSessions: GraphClient;
  readonly search: SearchClient;
  readonly tagRecords: TagRecordsClient;
  readonly presentation: VaultPresentation;
  readonly hostPresentation?: HostPresentation;
  workspace?: unknown;
  readonly commands?: unknown;
  readonly keymap?: unknown;
  readonly scopeManager?: unknown;
  readonly clipboard?: unknown;
  readonly fileDrag?: unknown;
  readonly wasm?: unknown;
  readonly devBridge?: unknown;
  readonly updates?: HostUpdateController;
  readonly editorControllers?: EditorControllersLike;
  requestFocusCheck(): void;
  resetIngressEpoch(reason?: string): void;
  dispose(): void;
}
