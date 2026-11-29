import { useSyncExternalStore } from "react";

import { useChromeAdapter } from "./context";
import type { ChromeAdapterSnapshot } from "./runtime";

export function useChromeSnapshot() {
  const adapter = useChromeAdapter();
  return useSyncExternalStore(adapter.subscribe, adapter.getSnapshot, adapter.getServerSnapshot);
}

/** Selector must return a primitive or a reference-stable value from the snapshot. */
export function useChromeSelector<T>(selector: (snapshot: ChromeAdapterSnapshot) => T): T {
  const adapter = useChromeAdapter();
  return useSyncExternalStore(
    adapter.subscribe,
    () => selector(adapter.getSnapshot()),
    () => selector(adapter.getServerSnapshot()),
  );
}

export function useChromeState() {
  return useChromeSelector((snapshot) => snapshot.chrome);
}
