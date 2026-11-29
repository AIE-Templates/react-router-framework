import type { OverlayAppearance } from "@repo/shared";
import { useEffect, useId, useSyncExternalStore } from "react";

import { useChromeAdapter } from "./context";

const serverDeclaration = () => undefined;

/** Declare a per-window override for this component's lifetime. */
export function useOverlayAppearance(overlayAppearance?: OverlayAppearance) {
  const runtime = useChromeAdapter();
  const declare = useSyncExternalStore(runtime.subscribe, runtime.getOverlayDeclaration, serverDeclaration);
  const owner = useId();
  const { color, symbolColor, height } = overlayAppearance ?? {};
  const ownsAppearance = color !== undefined || symbolColor !== undefined || height !== undefined;
  useEffect(() => {
    if (declare && ownsAppearance) void declare(owner, { color, symbolColor, height });
  }, [declare, owner, ownsAppearance, color, symbolColor, height]);
  useEffect(() => {
    if (!declare || !ownsAppearance) return undefined;
    return () => {
      void declare(owner, null);
    };
  }, [declare, owner, ownsAppearance]);
}
