import type { OverlayAppearance } from "@repo/shared";
import { useEffect, useRef, useSyncExternalStore } from "react";

import { useChromeAdapter } from "./context";

const serverDeclaration = () => undefined;

/** Declare a per-window override for this component's lifetime. */
export function useOverlayAppearance(overlayAppearance?: OverlayAppearance) {
  const runtime = useChromeAdapter();
  const declare = useSyncExternalStore(runtime.subscribe, runtime.getOverlayDeclaration, serverDeclaration);
  const owner = useRef<string>(undefined);
  const { color, symbolColor, height } = overlayAppearance ?? {};
  const ownsAppearance = color !== undefined || symbolColor !== undefined || height !== undefined;
  useEffect(() => {
    if (declare && ownsAppearance) {
      owner.current ??= Array.from(crypto.getRandomValues(new Uint32Array(4)), (value) =>
        value.toString(16).padStart(8, "0"),
      ).join("");
      void declare(owner.current, { color, symbolColor, height });
    }
  }, [declare, owner, ownsAppearance, color, symbolColor, height]);
  useEffect(() => {
    const token = owner.current;
    if (!declare || !ownsAppearance || !token) return undefined;
    return () => {
      void declare(token, null);
    };
  }, [declare, owner, ownsAppearance]);
}
