import { useContext } from "react";
import type { ViewServices } from "../types/index";
import { ViewServicesContext } from "./ViewServicesContext";

export function useViewServices(): ViewServices {
  const services = useContext(ViewServicesContext);
  if (!services) {
    throw new Error("useViewServices must be used within ViewServicesProvider");
  }
  return services;
}
