import type { AppEnvironment } from "@repo/shared";
import { createContext } from "react-router";

export type { AppEnvironment };

/**
 * Where the app runs, read with `context.get(shellContext)` in loaders and actions: `{ kind: "web" }`
 * or the desktop shell with its platform. Set by the host from its entry point (`createWebApp({ shell })`,
 * or `WEB_SHELL*` in development), independently of the UA-derived document environment.
 */
export const shellContext = createContext<AppEnvironment>({ kind: "web" });
