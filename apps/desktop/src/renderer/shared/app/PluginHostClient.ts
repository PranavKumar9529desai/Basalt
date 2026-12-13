import type { CoreTransport } from "./transport";

/** Lightweight facade over the plugin host endpoints. Stateless: pull-on-read. */
export class PluginHostClient {
  constructor(private readonly transport: CoreTransport) {}

  list<T = unknown>(): Promise<T> {
    return this.transport.query<T>("list_plugins");
  }

  listPlugins<T = unknown>(): Promise<T> {
    return this.list<T>();
  }

  setEnabled<T = unknown>(id: string, enabled: boolean): Promise<T> {
    return this.transport.query<T>("set_plugin_enabled", { id, enabled });
  }

  runCommand(commandId: string): Promise<void> {
    return this.transport.query<void>("run_plugin_command", {
      command_id: commandId,
    });
  }

  dispatchEvent(event: string, payload: string): Promise<void> {
    return this.transport.query<void>("dispatch_plugin_event", {
      event,
      payload,
    });
  }

  promptResult(promptId: number, value: string | null): Promise<void> {
    return this.transport.query<void>("plugin_ui_prompt_result", {
      prompt_id: promptId,
      value,
    });
  }
}
