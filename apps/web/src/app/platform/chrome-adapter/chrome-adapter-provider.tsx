import type { WindowChromeBridge } from "@repo/shared";
import { useEffect, useState, type ReactNode } from "react";

import { ChromeAdapterContext } from "./context";
import { createChromeAdapter, type ChromeSeed } from "./runtime";

export function ChromeAdapterProvider({
  initial,
  bridge,
  children,
}: {
  initial?: ChromeSeed;
  /** A new bridge or resolver reference reconnects the adapter. Keep resolvers stable across renders. */
  bridge?: WindowChromeBridge | null | (() => WindowChromeBridge | undefined);
  children: ReactNode;
}) {
  const [adapter] = useState(() => createChromeAdapter(initial));
  useEffect(() => adapter.connect(typeof bridge === "function" ? bridge() : (bridge ?? undefined)), [adapter, bridge]);
  return <ChromeAdapterContext.Provider value={adapter}>{children}</ChromeAdapterContext.Provider>;
}
