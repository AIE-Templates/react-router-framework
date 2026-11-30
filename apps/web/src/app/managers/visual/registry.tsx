import type { VisualRecord, AppEnvironment } from "@repo/shared";
import type { PropsWithChildren } from "react";

import { VisualManagerProvider } from "./provider";
export function VisualManagerRegistry({
  initialState,
  initialEnvironment,
  children,
}: PropsWithChildren<{ initialState?: VisualRecord; initialEnvironment?: AppEnvironment["kind"] }>) {
  return (
    <VisualManagerProvider initialRecord={initialState} initialEnvironment={initialEnvironment}>
      {children}
    </VisualManagerProvider>
  );
}
