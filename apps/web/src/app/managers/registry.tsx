import type { AppEnvironment } from "@repo/shared";
import type { PropsWithChildren } from "react";

import type { ManagersInitialState } from "./initial-state";
import { VisualManagerRegistry } from "./visual/registry";
export function ManagersRegistry({
  initialState,
  initialEnvironment,
  children,
}: PropsWithChildren<{ initialState?: ManagersInitialState; initialEnvironment?: AppEnvironment["kind"] }>) {
  return (
    <VisualManagerRegistry initialEnvironment={initialEnvironment} initialState={initialState?.visual}>
      {children}
    </VisualManagerRegistry>
  );
}
