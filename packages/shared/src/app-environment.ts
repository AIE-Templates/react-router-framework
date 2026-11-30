import { APP_ID, cookieSafe } from "./app-identity.ts";

export const DESKTOP_PLATFORMS = ["darwin", "win32", "linux"] as const;
export type DesktopPlatform = (typeof DESKTOP_PLATFORMS)[number];

export type AppEnvironment =
  | { readonly kind: "web" }
  | { readonly kind: "desktop"; readonly platform: DesktopPlatform; readonly osVersion: string };

export const WEB_ENVIRONMENT = Object.freeze({ kind: "web" } as const);

const product = `${cookieSafe(APP_ID)}-desktop/1`;
const version = "[A-Za-z0-9][A-Za-z0-9._+-]{0,63}";
const validVersion = new RegExp(`^${version}$`);
const token = new RegExp(`(?:^|[ \\t])${product} \\((${DESKTOP_PLATFORMS.join("|")}); (${version})\\)(?=[ \\t]|$)`);

export function desktopUserAgentToken({
  platform,
  osVersion,
}: {
  platform: DesktopPlatform;
  osVersion: string;
}): string {
  if (!DESKTOP_PLATFORMS.includes(platform) || typeof osVersion !== "string" || !validVersion.test(osVersion)) {
    throw new TypeError("Invalid desktop platform or OS version");
  }
  return `${product} (${platform}; ${osVersion})`;
}

/** Reads only the template's product token. Any page can forge it, so it identifies presentation only. */
export function environmentFromUserAgent(ua: string | null | undefined): AppEnvironment {
  const match = ua ? token.exec(ua) : null;
  const platform = DESKTOP_PLATFORMS.find((name) => name === match?.[1]);
  return platform && match ? { kind: "desktop", platform, osVersion: match[2] } : WEB_ENVIRONMENT;
}
