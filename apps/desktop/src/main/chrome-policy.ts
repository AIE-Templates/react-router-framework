import { VISUAL_DEFAULTS, type VisualPreferences } from "@repo/shared";

type ChromeMode = "native-overlay" | "custom-controls" | "system-decorated";
export type OverlayAppearance = Electron.TitleBarOverlayOptions;

export interface ChromePolicy {
  platform: string;
  requestedMode: ChromeMode;
  resolvedMode: Exclude<ChromeMode, "custom-controls">;
  fallbackReason?: string;
  appearance: OverlayAppearance;
  backgroundColor: string;
}

export function chromeAppearance(dark: boolean): OverlayAppearance & { color: string } {
  return { color: dark ? "#17191d" : "#ffffff", symbolColor: dark ? "#f3f4f6" : "#202124" };
}

/** Supported desktop platforms use native overlay unless system decoration is requested. */
export function resolveChromePolicy({
  platform,
  overlayHeight,
  requestedMode = "native-overlay",
  themePreference = VISUAL_DEFAULTS.colorScheme,
  darkColors = false,
}: {
  platform: string;
  requestedMode?: ChromeMode;
  overlayHeight?: number;
  themePreference?: VisualPreferences["colorScheme"];
  darkColors?: boolean;
}): ChromePolicy {
  const dark = themePreference === "dark" || (themePreference !== "light" && darkColors);
  const appearance = { ...chromeAppearance(dark), ...(overlayHeight !== undefined && { height: overlayHeight }) };
  const base = {
    platform,
    requestedMode,
    appearance,
    backgroundColor: appearance.color,
  };
  if (requestedMode === "system-decorated") return { ...base, resolvedMode: "system-decorated" };
  if (requestedMode === "custom-controls")
    return { ...base, resolvedMode: "system-decorated", fallbackReason: "custom-controls-not-implemented" };
  if (!["darwin", "win32", "linux"].includes(platform))
    return { ...base, resolvedMode: "system-decorated", fallbackReason: "unsupported-platform" };
  return { ...base, resolvedMode: "native-overlay" };
}

export function chromeWindowOptions(policy: ChromePolicy): {
  backgroundColor: string;
  titleBarStyle?: "hidden";
  titleBarOverlay?: boolean | OverlayAppearance;
} {
  if (policy.resolvedMode !== "native-overlay") return { backgroundColor: policy.backgroundColor };
  const height = policy.appearance.height;
  const macOverlay = height === undefined ? true : { height };
  return {
    backgroundColor: policy.backgroundColor,
    titleBarStyle: "hidden",
    // Electron 45's WindowButtonsProxy centers the actual AppKit button frames in this height.
    // Keep native margins: trafficLightPosition supplies a y margin that can disable that centering.
    // https://github.com/electron/electron/blob/v45.0.0/shell/browser/ui/cocoa/window_buttons_proxy.mm
    titleBarOverlay: policy.platform === "darwin" ? macOverlay : policy.appearance,
  };
}
