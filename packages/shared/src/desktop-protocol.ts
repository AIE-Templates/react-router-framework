import { DESKTOP_PLATFORMS, type DesktopPlatform, type AppEnvironment, WEB_ENVIRONMENT } from "./app-environment.ts";

export interface DesktopBridge {
  readonly platform: string;
  readonly version: string;
  readonly visualSeed: VisualMirrorSnapshot | null;
  readVisual(this: void): VisualMirrorSnapshot;
  pushVisual(this: void, raw: string): Promise<"ok" | "failed" | "unavailable">;
}

export interface VisualMirrorSnapshot {
  record: string | null;
  pending: boolean;
  fixedAppearance?: "light" | "dark";
}
export const DESKTOP_VISUAL_IPC = { read: "desktop:visual:read", push: "desktop:visual:push" } as const;

/**
 * The shell described by environment variables, for entries that are started by another process
 * rather than called with options: the desktop dev script starts `react-router dev` with
 * `WEB_SHELL=desktop`, `WEB_SHELL_PLATFORM` (`darwin`, `win32` or `linux`), and `WEB_SHELL_OS_VERSION`. Anything else, an unknown
 * platform included, is the web shell.
 */
export function shellFromEnv(env: Record<string, string | undefined>): AppEnvironment {
  const platform = env.WEB_SHELL_PLATFORM;
  if (env.WEB_SHELL !== "desktop" || !isDesktopPlatform(platform)) return WEB_ENVIRONMENT;
  return {
    kind: "desktop",
    platform,
    osVersion: env.WEB_SHELL_OS_VERSION ?? "",
  };
}

function isDesktopPlatform(value: string | undefined): value is DesktopPlatform {
  return (DESKTOP_PLATFORMS as readonly (string | undefined)[]).includes(value);
}
