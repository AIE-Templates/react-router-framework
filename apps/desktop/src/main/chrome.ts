import { nativeTheme } from "electron";

import { chromeAppearance, type ChromePolicy, type OverlayAppearance } from "./chrome-policy.ts";
import type { Logger } from "./log.ts";
import type { VisualMirror } from "./visual-mirror.ts";

interface ThemeWindow extends NodeJS.EventEmitter {
  isDestroyed(): boolean;
  setTitleBarOverlay(appearance: OverlayAppearance): void;
  setBackgroundColor(color: string): void;
  webContents: NodeJS.EventEmitter;
}

// NativeTheme is process-wide. Window subscriptions last exactly as long as their native chrome.
const themeListeners = new Set<() => void>();
const notifyThemeListeners = () => {
  for (const listener of themeListeners) listener();
};

export function installWindowTheme(
  win: ThemeWindow,
  policy: ChromePolicy,
  log: Logger,
  mirror: VisualMirror,
  fixedAppearance?: "light" | "dark",
): () => void {
  // Retain the emitter for cleanup after Electron destroys the window.
  const contents = win.webContents;
  const overlayAvailable =
    policy.resolvedMode === "native-overlay" && (policy.platform === "win32" || policy.platform === "linux");
  // Cache successful writes only. Electron retains the creation height when updating colors.
  let appearance: OverlayAppearance = {};
  const isDark = () => {
    if (fixedAppearance) return fixedAppearance === "dark";
    const preference = mirror.colorScheme();
    return preference === "dark" || (preference === "auto" && nativeTheme.shouldUseDarkColors);
  };
  const applyTheme = () => {
    if (win.isDestroyed()) return;
    const colors = chromeAppearance(isDark());
    try {
      win.setBackgroundColor(colors.color);
    } catch {
      log.warn({}, "window background update failed");
    }
    if (!overlayAvailable) return;
    if (colors.color === appearance.color && colors.symbolColor === appearance.symbolColor) return;
    try {
      win.setTitleBarOverlay(colors);
      appearance = colors;
    } catch {
      log.warn({}, "window overlay appearance update failed");
    }
  };
  const releaseTheme = mirror.onColorSchemeChange(applyTheme);
  const themeChanged = () => {
    if (!win.isDestroyed() && mirror.colorScheme() === "auto") applyTheme();
  };
  if (themeListeners.size === 0) nativeTheme.on("updated", notifyThemeListeners);
  themeListeners.add(themeChanged);
  contents.on("did-navigate", applyTheme);
  contents.on("render-process-gone", applyTheme);
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;

    releaseTheme();
    themeListeners.delete(themeChanged);
    if (themeListeners.size === 0) nativeTheme.off("updated", notifyThemeListeners);
    contents.off("did-navigate", applyTheme);
    contents.off("render-process-gone", applyTheme);
    win.off("closed", dispose);
  };
  win.once("closed", dispose);

  return dispose;
}
