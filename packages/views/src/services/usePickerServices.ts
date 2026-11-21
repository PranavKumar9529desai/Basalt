import { useSyncExternalStore } from "react";

import type { PickerServices } from "../types/index";
import {
  getPickerServices,
  subscribePickerServices,
} from "./pickerServicesStore";

export function usePickerServices(): PickerServices {
  const services = useSyncExternalStore(
    subscribePickerServices,
    getPickerServices,
    getPickerServices,
  );
  if (!services) {
    throw new Error(
      "usePickerServices: no picker services installed — the shell must install them before rendering pickers",
    );
  }
  return services;
}
