import { installServiceWorkerCookiePreload, installWindowCookiePreload } from "@electron-webhost/cookies/preload";
import {
  applyPreference,
  DESKTOP_PREFS_IPC,
  type DesktopBridge,
  DESKTOP_VISUAL_IPC,
  type VisualMirrorSnapshot,
  type PreferenceUpdateResult,
} from "@repo/shared";
import { contextBridge, ipcRenderer } from "electron";

import { APP_HOST, APP_ORIGIN } from "~/main/app-url.ts";

const cookiePreload = { appOrigin: APP_ORIGIN, appHost: APP_HOST, prefix: "desktop", ipcRenderer, contextBridge };
if (process.type === "service-worker") {
  installServiceWorkerCookiePreload(cookiePreload);
} else {
  if (process.isMainFrame) installDesktopBridge();
  installWindowCookiePreload({ ...cookiePreload, frame: window, isMainFrame: process.isMainFrame });
}

function installDesktopBridge() {
  // Sandboxed: bundled as one CommonJS file, with only Electron required at runtime.
  const versionArg = process.argv.find((arg) => arg.startsWith("--desktop-app-version="));
  let visualSeed: VisualMirrorSnapshot | null = null;
  try {
    visualSeed = readVisual();
  } catch {
    // A live read can recover after document start.
  }
  const bridge: DesktopBridge = {
    visualSeed,
    readVisual,
    async pushVisual(raw) {
      try {
        const result: unknown = await ipcRenderer.invoke(DESKTOP_VISUAL_IPC.push, raw);
        return result === "ok" || result === "failed" ? result : "unavailable";
      } catch {
        return "unavailable";
      }
    },
    platform: process.platform,
    version: versionArg ? versionArg.slice("--desktop-app-version=".length) : "",
    subscribePreferences(rendered, listener) {
      if (!rendered || typeof rendered !== "object" || Array.isArray(rendered) || typeof listener !== "function")
        return () => {};
      let active = true;
      const changed = () => {
        if (active) listener();
      };
      ipcRenderer.on(DESKTOP_PREFS_IPC.changed, changed);
      // A peer may have written after SSR took its snapshot but before hydration subscribed.
      void ipcRenderer
        .invoke(DESKTOP_PREFS_IPC.snapshot)
        .then((snapshot: unknown) => {
          if (
            snapshot &&
            typeof snapshot === "object" &&
            (Object.keys(snapshot).length !== Object.keys(rendered).length ||
              Object.entries(snapshot).some(([key, value]) => rendered[key] !== value))
          )
            changed();
          return undefined;
        })
        .catch(() => {});
      return () => {
        active = false;
        ipcRenderer.off(DESKTOP_PREFS_IPC.changed, changed);
      };
    },
    // `null` is how removal crosses IPC; through setPref it is an invalid value like `undefined`.
    setPref: async (key, value) =>
      value === null ? { status: "rejected", reason: "invalid-value" } : updatePref(key, value),
    removePref: (key) => updatePref(key, null),
  };
  contextBridge.exposeInMainWorld("desktop", bridge);
  requestAnimationFrame(() => {
    requestAnimationFrame(() => ipcRenderer.send("desktop:first-paint"));
  });
}

/** Checks the shape here, so a bad call never crosses IPC; the main process checks again and owns the limits. */
async function updatePref(key: unknown, value: unknown): Promise<PreferenceUpdateResult> {
  const checked = applyPreference({}, key, value);
  if (!checked.ok) return { status: "rejected", reason: checked.reason };
  try {
    const response: unknown = await ipcRenderer.invoke(DESKTOP_PREFS_IPC.set, { key, value });
    if (typeof response === "object" && response !== null && "status" in response) {
      if (response.status === "applied") return { status: "applied" };
      if (
        response.status === "rejected" &&
        "reason" in response &&
        typeof response.reason === "string" &&
        response.reason.length <= 128
      )
        return { status: "rejected", reason: response.reason };
    }
    return { status: "rejected", reason: "invalid-response" };
  } catch {
    return { status: "rejected", reason: "bridge-unavailable" };
  }
}

function readVisual(): VisualMirrorSnapshot {
  const value: unknown = ipcRenderer.sendSync(DESKTOP_VISUAL_IPC.read);
  if (
    typeof value !== "object" ||
    !value ||
    !("record" in value) ||
    (value.record !== null && typeof value.record !== "string") ||
    !("pending" in value) ||
    typeof value.pending !== "boolean"
  )
    throw new Error("Visual mirror unavailable");
  const fixed = "fixedAppearance" in value ? value.fixedAppearance : undefined;
  return {
    record: value.record,
    pending: value.pending,
    ...((fixed === "light" || fixed === "dark") && { fixedAppearance: fixed }),
  };
}
