import { WEB_ENVIRONMENT, type AppEnvironment } from "@repo/shared";
import { useSyncExternalStore, type PropsWithChildren } from "react";

import { EnvironmentContext } from "./context";

// The application session's UA is fixed for the lifetime of the document.
const subscribe = () => () => {};

export function EnvironmentProvider({ environment, children }: PropsWithChildren<{ environment: AppEnvironment }>) {
  const snapshot = useSyncExternalStore(
    subscribe,
    () => environment,
    () => (APP_SSR ? environment : WEB_ENVIRONMENT),
  );
  return <EnvironmentContext.Provider value={snapshot}>{children}</EnvironmentContext.Provider>;
}
