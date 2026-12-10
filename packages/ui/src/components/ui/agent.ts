/**
 * Adapter door for the vendor agent factory (ADR-0136). App code imports
 * `createAgent` from here; the vendor package appears in this module only,
 * so the bridge shares the vendor core copy the components use.
 */
export { createAgent, type AgentComponent } from "@ui-sdk/react/agent";
