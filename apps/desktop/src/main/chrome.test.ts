import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const theme = vi.hoisted(() => ({
  shouldUseDarkColors: false,
  on: vi.fn<(event: string, handler: () => void) => void>(),
  off: vi.fn<(event: string, handler: () => void) => void>(),
}));
vi.mock("electron", () => ({ nativeTheme: theme }));

import { resolveChromePolicy } from "./chrome-policy.ts";
import { installWindowTheme } from "./chrome.ts";
import { createVisualMirror } from "./visual-mirror.ts";

class FakeWindow extends EventEmitter {
  webContents = new EventEmitter();
  isDestroyed = () => false;
  setBackgroundColor = vi.fn<(color: string) => void>();
  setTitleBarOverlay = vi.fn<(...args: unknown[]) => void>();
}
const log = {
  warn: vi.fn<(...args: unknown[]) => void>(),
  error: vi.fn<(...args: unknown[]) => void>(),
  info: vi.fn<(...args: unknown[]) => void>(),
  debug: vi.fn<(...args: unknown[]) => void>(),
};
const directories: string[] = [];
function themeFixture() {
  const directory = mkdtempSync(join(tmpdir(), "window-theme-"));
  directories.push(directory);
  return createVisualMirror(directory, { log });
}
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});
function setup(platform = "win32", store = themeFixture(), fixedAppearance?: "light" | "dark") {
  const win = new FakeWindow();
  const dispose = installWindowTheme(
    win,
    resolveChromePolicy({ platform, overlayHeight: 42 }),
    log,
    store,
    fixedAppearance,
  );
  return { win, dispose, store };
}

beforeEach(() => {
  vi.clearAllMocks();
  theme.shouldUseDarkColors = false;
});

describe("native window theme", () => {
  it("applies the current overlay on first navigation even when a child was created under an earlier theme", () => {
    const { win, dispose } = setup();
    win.webContents.emit("did-navigate", {}, "app://app/");
    expect(win.setTitleBarOverlay).toHaveBeenCalledOnce();
    win.webContents.emit("did-navigate", {}, "app://app/editor");
    expect(win.setTitleBarOverlay).toHaveBeenCalledOnce();
    dispose();
  });

  it("retries the current theme after a failed native overlay write", () => {
    const { win, dispose } = setup();
    try {
      win.setTitleBarOverlay.mockImplementationOnce(() => {
        throw new Error("native update failed");
      });
      win.webContents.emit("did-navigate");
      expect(log.warn).toHaveBeenCalledWith({}, "window overlay appearance update failed");
      expect(win.setBackgroundColor).toHaveBeenCalledWith("#ffffff");
      win.webContents.emit("did-navigate");
      expect(win.setTitleBarOverlay).toHaveBeenCalledTimes(2);
      expect(win.setTitleBarOverlay).toHaveBeenLastCalledWith({ color: "#ffffff", symbolColor: "#202124" });
    } finally {
      dispose();
    }
  });

  it("follows system appearance until close without changing native macOS button geometry", () => {
    const { win } = setup("darwin");
    const updated = theme.on.mock.calls.find(([event]) => event === "updated")![1];
    theme.shouldUseDarkColors = true;
    updated();
    expect(win.setBackgroundColor).toHaveBeenCalledWith("#17191d");
    expect(win.setTitleBarOverlay).not.toHaveBeenCalled();
    win.emit("closed");
    expect(theme.off).toHaveBeenCalledWith("updated", updated);
  });
  it("cleans up after Electron destroys the BrowserWindow webContents getter", () => {
    const { win } = setup();
    const contents = win.webContents;
    Object.defineProperty(win, "webContents", {
      get: () => {
        throw new Error("Object has been destroyed");
      },
    });
    expect(() => win.emit("closed")).not.toThrow();
    expect(contents.listenerCount("did-navigate")).toBe(0);
    expect(contents.listenerCount("render-process-gone")).toBe(0);
  });
});

it("fans out system changes through one native listener and releases each closed window", () => {
  const windows = Array.from({ length: 12 }, () => setup());
  const [explicit, closed, ...following] = windows;
  try {
    explicit.store.push(
      JSON.stringify({ version: 1, stamp: { t: 1, id: "a" }, preferences: { colorScheme: "light" } }),
    );
    closed.win.emit("closed");
    expect(theme.on).toHaveBeenCalledTimes(1);
    expect(theme.off).not.toHaveBeenCalled();
    const notify = theme.on.mock.calls[0][1];
    theme.shouldUseDarkColors = true;
    notify();
    expect(explicit.win.setBackgroundColor).toHaveBeenCalledExactlyOnceWith("#ffffff");
    expect(closed.win.setBackgroundColor).not.toHaveBeenCalled();
    for (const item of following) expect(item.win.setBackgroundColor).toHaveBeenCalledExactlyOnceWith("#17191d");
  } finally {
    for (const item of windows) item.dispose();
  }
  expect(theme.off).toHaveBeenCalledExactlyOnceWith("updated", theme.on.mock.calls[0][1]);
});

it.each(["light", "dark"] as const)(
  "applies global scheme changes while a fixed %s window keeps its own background and overlay",
  (appearance) => {
    const store = themeFixture();
    const primary = setup("win32", store);
    const fixed = setup("win32", store, appearance);
    let t = 0;
    try {
      // Explicit light, explicit dark, then auto on a light system.
      for (const [colorScheme, background] of [
        ["light", "#ffffff"],
        ["dark", "#17191d"],
        ["auto", "#ffffff"],
      ] as const) {
        expect(
          store.push(JSON.stringify({ version: 1, stamp: { t: ++t, id: "a" }, preferences: { colorScheme } })),
        ).toBe("ok");
        expect(primary.win.setBackgroundColor).toHaveBeenLastCalledWith(background);
        expect(fixed.win.setBackgroundColor).toHaveBeenLastCalledWith(appearance === "dark" ? "#17191d" : "#ffffff");
        expect(fixed.win.setTitleBarOverlay).toHaveBeenLastCalledWith({
          color: appearance === "dark" ? "#17191d" : "#ffffff",
          symbolColor: appearance === "dark" ? "#f3f4f6" : "#202124",
        });
      }
    } finally {
      primary.dispose();
      fixed.dispose();
    }
  },
);
