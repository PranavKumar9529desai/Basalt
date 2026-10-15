import type { ReactNode } from "react";
import type { ViewServices } from "../types/index";
import { ViewServicesContext } from "./ViewServicesContext";

export function ViewServicesProvider({
  services,
  children,
}: {
  services: ViewServices;
  children: ReactNode;
}) {
  return (
    <ViewServicesContext.Provider value={services}>
      {children}
    </ViewServicesContext.Provider>
  );
}
