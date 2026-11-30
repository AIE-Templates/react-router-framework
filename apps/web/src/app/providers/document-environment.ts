import type { AppEnvironment } from "@repo/shared";
import { createContext } from "react";

/** Set for each server document render, including root error documents. */
export const DocumentEnvironmentContext = createContext<AppEnvironment | null>(null);
