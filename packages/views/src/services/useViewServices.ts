import { useSyncExternalStore } from "react";
import type { ViewServices } from "../types/index";
import { getViewServices, subscribeViewServices } from "./viewServicesStore";

export function useViewServices(): ViewServices {
  const services = useSyncExternalStore(
    subscribeViewServices,
    getViewServices,
    getViewServices,
  );
  if (!services) {
    throw new Error(
      "useViewServices: no view services installed — the shell must call installViewServices() before rendering views",
    );
  }
  return services;
}
