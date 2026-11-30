import type { Shell } from "@repo/shared";
import { createContext } from "react";

export interface AppEnvironment {
  readonly shell: Shell;
}

export const EnvironmentContext = createContext<AppEnvironment | null>(null);
