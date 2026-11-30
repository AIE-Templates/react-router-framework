import type { Shell } from "@repo/shared";
import { useMemo, type ReactNode } from "react";

import { EnvironmentContext } from "./context";

export function EnvironmentProvider({ shell, children }: { shell: Shell; children: ReactNode }) {
  const environment = useMemo(() => ({ shell }), [shell]);
  return <EnvironmentContext.Provider value={environment}>{children}</EnvironmentContext.Provider>;
}
