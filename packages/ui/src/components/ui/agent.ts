/**
 * Adapter door for the vendor agent factory (ADR-0136/ADR-0151). App code
 * imports `createAgent` from here; this module re-exports the core agent
 * factory (`@ui-sdk/core/agent`, the same registry the vanilla primitives use).
 */
export { createAgent, type AgentComponent } from "@ui-sdk/core/agent";
