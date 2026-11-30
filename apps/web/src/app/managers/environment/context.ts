import type { AppEnvironment } from "@repo/shared";
import { createContext } from "react";

export const EnvironmentContext = createContext<AppEnvironment | null>(null);
