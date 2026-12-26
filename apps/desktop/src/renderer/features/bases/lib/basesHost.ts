import type { EndpointTables } from "@workspace/platform";
import type { ViewServices } from "@workspace/app-api";
import {
  getBasesFeatureState,
  type BasesHostPort,
} from "./basesFeatureState";

export type { BasesHostPort } from "./basesFeatureState";

export function configureBasesHost(port: BasesHostPort | null): void {
  const state = getBasesFeatureState();
  if (state) state.host = port;
}

export function basesHost(): BasesHostPort | null {
  return getBasesFeatureState()?.host ?? null;
}

export function requireBasesEndpoints(): EndpointTables {
  const endpoints = basesHost()?.endpoints();
  if (!endpoints) throw new Error("Bases host endpoints are not configured.");
  return endpoints;
}

export function basesServices(): ViewServices | undefined {
  return basesHost()?.services;
}
