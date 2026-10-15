import { createContext } from "react";
import type { ViewServices } from "../types/index";

export const ViewServicesContext = createContext<ViewServices | null>(null);
