import { installServiceWorkerCookiePreload, installWindowCookiePreload } from "@electron-webhost/cookies/preload";
import {
  applyPreference,
  DESKTOP_CHROME_IPC,
  DESKTOP_PREFS_IPC,
  type DesktopBridge,
  type DesktopWindowState,
  type OverlayAppearanceResult,
  desktopBootstrapFromArguments,
  isDesktopWindowState,
  parseOverlayAppearance,
  parseOverlayDeclaration,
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

function notify(callback: () => void) {
  try {
    callback();
  } catch (error) {
    queueMicrotask(() => {
      throw error;
    });
  }
}

function installDesktopBridge() {
  // Sandboxed: bundled as one CommonJS file, with only Electron required at runtime.
  const versionArg = process.argv.find((arg) => arg.startsWith("--desktop-app-version="));
  const bootstrap = desktopBootstrapFromArguments(process.argv);
  const listeners = new Map<(state: DesktopWindowState) => void, (() => void) | undefined>();
  let token: string | undefined;
  let generation = 0;
  let current: DesktopWindowState | undefined;

  const receive = (payload: unknown) => {
    if (
      typeof payload !== "object" ||
      payload === null ||
      !("token" in payload) ||
      payload.token !== token ||
      !("state" in payload)
    )
      return false;
    const next = payload.state;
    if (!isDesktopWindowState(next)) return false;
    if (current && next.revision <= current.revision) return true;
    const state = Object.freeze({ ...next });
    current = state;
    const registrations = [...listeners.keys()];
    for (const listener of registrations) {
      if (listeners.has(listener)) listener(state);
    }
    return true;
  };
  const onState = (_event: Electron.IpcRendererEvent, payload: unknown) => receive(payload);
  const stop = () => {
    ++generation;
    if (token) ipcRenderer.send(DESKTOP_CHROME_IPC.unsubscribe, token);
    token = undefined;
    current = undefined;
    ipcRenderer.off(DESKTOP_CHROME_IPC.state, onState);
  };

  // Overlay declarations are scoped to the committed document.
  let visualDocument: Promise<string> | undefined;
  async function invokeForDocument(channel: string, input: object): Promise<unknown> {
    visualDocument ??= ipcRenderer
      .invoke(DESKTOP_CHROME_IPC.visualDocument)
      .then((issued: unknown) => {
        if (typeof issued !== "string" || !issued) throw new Error("Missing visual document token");
        return issued;
      })
      .catch((error: unknown) => {
        visualDocument = undefined;
        throw error;
      });
    return ipcRenderer.invoke(channel, { ...input, document: await visualDocument });
  }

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
    bootstrap,
    subscribeWindowState(listener, onUnavailable) {
      if (typeof listener !== "function") return () => {};
      // Each call owns its subscription, even when the same callback is registered twice.
      const owned = (state: DesktopWindowState) => notify(() => listener(state));
      listeners.set(owned, typeof onUnavailable === "function" ? onUnavailable : undefined);
      if (!token) {
        const activeGeneration = ++generation;
        token = `${activeGeneration}-${Math.random().toString(36).slice(2)}`;
        const fail = () => {
          if (activeGeneration !== generation) return;
          const callbacks = [...listeners.values()];
          listeners.clear();
          stop();
          for (const callback of callbacks) {
            if (callback) notify(callback);
          }
        };
        // Listen before invoking: updates sent between registration and invoke resolution are retained.
        ipcRenderer.on(DESKTOP_CHROME_IPC.state, onState);
        void ipcRenderer.invoke(DESKTOP_CHROME_IPC.subscribe, token).then((payload: unknown) => {
          if (activeGeneration === generation && !receive(payload)) fail();
          return undefined;
        }, fail);
      } else if (current) {
        owned(current);
      }
      let subscribed = true;
      return () => {
        if (!subscribed) return;
        subscribed = false;
        if (listeners.delete(owned) && listeners.size === 0) stop();
      };
    },
    declareOverlayAppearance(input) {
      const declaration = parseOverlayDeclaration(input);
      if (!declaration) return Promise.resolve({ status: "rejected", reason: "invalid-appearance" });
      return invokeAppearance(() => invokeForDocument(DESKTOP_CHROME_IPC.declaration, { declaration }));
    },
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
  window.addEventListener("unload", () => {
    listeners.clear();
    stop();
  });

  // The first frame remains independent of bootstrap and the optional state enhancement.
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

async function invokeAppearance(request: () => Promise<unknown>): Promise<OverlayAppearanceResult> {
  try {
    const response = await request();
    if (typeof response === "object" && response !== null && "status" in response) {
      if (response.status === "applied" && "appearance" in response) {
        const accepted = parseOverlayAppearance(response.appearance);
        if (accepted) return { status: "applied", appearance: accepted };
      }
      if (
        (response.status === "unsupported" || response.status === "rejected") &&
        "reason" in response &&
        typeof response.reason === "string" &&
        response.reason.length <= 128
      )
        return { status: response.status, reason: response.reason };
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
