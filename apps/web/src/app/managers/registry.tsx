import type { AppEnvironment } from "@repo/shared";
import type { PropsWithChildren } from "react";

import type { NativeVisualSource } from "~/managers/visual/types";

import type { ManagersInitialState } from "./initial-state";
import { VisualManagerRegistry } from "./visual/registry";

export function ManagersRegistry({
  initialState,
  initialEnvironment,
  nativeSource,
  children,
}: PropsWithChildren<{
  initialState?: ManagersInitialState;
  initialEnvironment?: AppEnvironment["kind"];
  nativeSource?: NativeVisualSource;
}>) {
  return (
    <VisualManagerRegistry
      nativeSource={nativeSource}
      initialEnvironment={initialEnvironment}
      initialState={initialState?.visual}
    >
      {children}
    </VisualManagerRegistry>
  );
}
