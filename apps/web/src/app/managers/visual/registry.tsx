import type { VisualRecord, AppEnvironment } from "@repo/shared";
import type { PropsWithChildren } from "react";

import type { NativeVisualSource } from "~/managers/visual/types";

import { VisualManagerProvider } from "./provider";

export function VisualManagerRegistry({
  initialState,
  initialEnvironment,
  nativeSource,
  children,
}: PropsWithChildren<{
  initialState?: VisualRecord;
  initialEnvironment?: AppEnvironment["kind"];
  nativeSource?: NativeVisualSource;
}>) {
  return (
    <VisualManagerProvider
      initialRecord={initialState}
      nativeSource={nativeSource}
      initialEnvironment={initialEnvironment}
    >
      {children}
    </VisualManagerProvider>
  );
}
