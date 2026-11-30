import { installServiceWorkerCookiePreload, installWindowCookiePreload } from "@electron-webhost/cookies/preload";
import { type DesktopBridge, DESKTOP_VISUAL_IPC, type VisualMirrorSnapshot } from "@repo/shared";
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
  };
  contextBridge.exposeInMainWorld("desktop", bridge);
  requestAnimationFrame(() => {
    requestAnimationFrame(() => ipcRenderer.send("desktop:first-paint"));
  });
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
