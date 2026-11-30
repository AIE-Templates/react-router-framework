import { WEB_SHELL, type Shell } from "@repo/shared";
import { type ReactNode } from "react";

import { EnvironmentProvider } from "~/managers/environment/environment-provider";
import type { ManagersInitialState } from "~/managers/initial-state";
import { ManagersRegistry } from "~/managers/registry";

export function AppRoot({
  shell,
  children,
  managersInitialState,
}: {
  shell?: Shell;
  children: ReactNode;
  managersInitialState?: ManagersInitialState;
}) {
  return (
    <EnvironmentProvider shell={shell ?? WEB_SHELL}>
      <ManagersRegistry initialShell={shell?.kind} initialState={managersInitialState}>
        {children}
      </ManagersRegistry>
    </EnvironmentProvider>
  );
}
