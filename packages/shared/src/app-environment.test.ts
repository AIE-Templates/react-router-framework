import { describe, expect, it } from "vitest";

import {
  DESKTOP_PLATFORMS,
  WEB_ENVIRONMENT,
  desktopUserAgentToken,
  environmentFromUserAgent,
} from "./app-environment.ts";
import { APP_ID, cookieSafe } from "./app-identity.ts";

const product = `${cookieSafe(APP_ID)}-desktop`;
const windowsToken = `${product}/1 (win32; 10.0.26100)`;

describe("desktop user agent", () => {
  it.each([
    ["darwin", "26.1"],
    ["win32", "10.0.26100"],
    ["linux", "6.12.3-arch1_1+debug"],
  ] as const)("round-trips the %s product", (platform, osVersion) => {
    const token = desktopUserAgentToken({ platform, osVersion });
    expect(token).toBe(`${product}/1 (${platform}; ${osVersion})`);
    expect(environmentFromUserAgent(token)).toEqual({ kind: "desktop", platform, osVersion });
  });

  it.each([
    `Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/150.0 Safari/537.36 ${windowsToken}`,
    `${windowsToken} Safari/537.36`,
    `Mozilla/5.0 (X11; (Linux))\t${windowsToken}\tOther/2`,
  ])("recognizes the complete product among other products and comments", (ua) => {
    expect(environmentFromUserAgent(ua)).toEqual({ kind: "desktop", platform: "win32", osVersion: "10.0.26100" });
  });

  it.each([undefined, null, "", "Mozilla/5.0 (Macintosh) Chrome/145 Electron/41.0 Safari/537.36"])(
    "defaults to web without the application product",
    (ua) => expect(environmentFromUserAgent(ua)).toBe(WEB_ENVIRONMENT),
  );

  it.each([
    `other-app-desktop/1 (win32; 10)`,
    `prefix-${windowsToken}`,
    `Other/1/${windowsToken}`,
    `${windowsToken}suffix`,
    `${windowsToken}\nOther/2`,
    `${product}/2 (win32; 10)`,
    `${product}/1 (Win32; 10)`,
    `${product}/1 (android; 10)`,
    `${product}/1 (win32;10)`,
    `${product}/1  (win32; 10)`,
    `${product}/1 (win32; 10`,
    `${product}/1 (linux; 6.12; extra)`,
  ])("rejects a malformed or partial product: %s", (ua) => {
    expect(environmentFromUserAgent(ua)).toBe(WEB_ENVIRONMENT);
  });

  it.each(["", "-1", "10 0", "1/2", "1;2", "1)injected", "1\r\n", "１２", "1".repeat(65), "1".repeat(8192)])(
    "rejects invalid versions in both directions",
    (osVersion) => {
      expect(() => desktopUserAgentToken({ platform: "linux", osVersion })).toThrow(TypeError);
      expect(environmentFromUserAgent(`${product}/1 (linux; ${osVersion})`)).toBe(WEB_ENVIRONMENT);
    },
  );

  it("validates generator inputs received from untyped callers", () => {
    expect(() => desktopUserAgentToken({ platform: "linux", osVersion: "1) Other/2" })).toThrow(TypeError);
    // @ts-expect-error Exercise runtime validation for JavaScript callers.
    expect(() => desktopUserAgentToken({ platform: "android", osVersion: "1" })).toThrow(TypeError);
    // @ts-expect-error Exercise runtime validation for JavaScript callers.
    expect(() => desktopUserAgentToken({ platform: "linux", osVersion: 10 })).toThrow(TypeError);
  });

  it.each(DESKTOP_PLATFORMS)("accepts the maximum length on %s", (platform) => {
    const osVersion = "a".repeat(64);
    expect(environmentFromUserAgent(desktopUserAgentToken({ platform, osVersion }))).toEqual({
      kind: "desktop",
      platform,
      osVersion,
    });
  });
});
