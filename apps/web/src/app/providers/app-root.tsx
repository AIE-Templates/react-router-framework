import { environmentFromUserAgent } from "@repo/shared";
import { useContext, useMemo, type PropsWithChildren } from "react";

import { EnvironmentProvider } from "~/managers/environment/environment-provider";
import type { ManagersInitialState } from "~/managers/initial-state";
import { ManagersRegistry } from "~/managers/registry";
import { desktopVisualSource } from "~/platform/electron/visual-source";

import { DocumentEnvironmentContext } from "./document-environment";

export function AppRoot({
  children,
  managersInitialState,
}: PropsWithChildren<{ managersInitialState?: ManagersInitialState }>) {
  const requestEnvironment = useContext(DocumentEnvironmentContext);
  const environment = useMemo(
    () =>
      requestEnvironment ?? environmentFromUserAgent(typeof window === "undefined" ? null : window.navigator.userAgent),
    [requestEnvironment],
  );
  return (
    <EnvironmentProvider environment={environment}>
      <ManagersRegistry
        nativeSource={desktopVisualSource}
        initialEnvironment={environment.kind}
        initialState={managersInitialState}
      >
        {children}
      </ManagersRegistry>
    </EnvironmentProvider>
  );
}
