import type { DesktopBridge } from "@repo/shared";
import { DESKTOP_PREFS_IPC, DESKTOP_VISUAL_IPC } from "@repo/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const wire = vi.hoisted(() => ({
  workerCookies: vi.fn<() => void>(),
  cookies: vi.fn<() => void>(),
  sendSync: vi.fn<() => unknown>(() => ({ record: null, pending: false })),
  expose: vi.fn<(key: string, bridge: DesktopBridge) => void>(),
  invoke: vi.fn<(channel: string, payload: unknown) => Promise<unknown>>(),
  on: vi.fn<(channel: string, callback: (event: unknown, payload: unknown) => void) => void>(),
  off: vi.fn<(channel: string, callback: (event: unknown, payload: unknown) => void) => void>(),
  send: vi.fn<(channel: string, payload?: unknown) => void>(),
}));
vi.mock("@electron-webhost/cookies/preload", () => ({
  installWindowCookiePreload: wire.cookies,
  installServiceWorkerCookiePreload: wire.workerCookies,
}));
vi.mock("electron", () => ({ contextBridge: { exposeInMainWorld: wire.expose }, ipcRenderer: wire }));

function deferred() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
async function load() {
  await import("./preload.ts");
  expect(wire.cookies).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ frame: window, isMainFrame: true }));
  return wire.expose.mock.calls[0][1];
}

const isMainFrameDescriptor = Object.getOwnPropertyDescriptor(process, "isMainFrame");
beforeEach(() => {
  Object.defineProperty(process, "isMainFrame", { configurable: true, value: true });
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubGlobal("window", { addEventListener: vi.fn<(event: string, callback: () => void) => void>() });
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callback(0);
    return 1;
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  if (isMainFrameDescriptor) Object.defineProperty(process, "isMainFrame", isMainFrameDescriptor);
  else Reflect.deleteProperty(process, "isMainFrame");
});

it("exposes the desktop capabilities before announcing the second animation frame", async () => {
  const frame = vi.fn<(callback: FrameRequestCallback) => number>(() => 1);
  vi.stubGlobal("requestAnimationFrame", frame);
  const bridge = await load();
  expect(Object.keys(bridge).toSorted()).toEqual([
    "platform",
    "pushVisual",
    "readVisual",
    "removePref",
    "setPref",
    "subscribePreferences",
    "version",
    "visualSeed",
  ]);
  expect(wire.send).not.toHaveBeenCalled();
  frame.mock.calls[0][0](0);
  expect(wire.send).not.toHaveBeenCalled();
  frame.mock.calls[1][0](16);
  expect(wire.send).toHaveBeenCalledExactlyOnceWith("desktop:first-paint");
});

describe("sandbox preload preference bridge", () => {
  it("rejects bad keys and values before IPC", async () => {
    const bridge = await load();
    // What a page's untyped script can pass.
    const loose: { setPref(this: void, key: unknown, value: unknown): Promise<unknown> } = bridge;
    expect(await bridge.setPref("bad key", "x")).toEqual({ status: "rejected", reason: "invalid-key" });
    expect(await loose.setPref("theme", { x: 1 })).toEqual({ status: "rejected", reason: "invalid-value" });
    expect(await loose.setPref("theme", null)).toEqual({ status: "rejected", reason: "invalid-value" });
    expect(await bridge.removePref("__proto__")).toEqual({ status: "rejected", reason: "invalid-key" });
    expect(wire.invoke).not.toHaveBeenCalled();
  });

  it("sends sets and removals, and passes on only well-formed results", async () => {
    const bridge = await load();
    wire.invoke.mockResolvedValueOnce({ status: "applied", extra: "dropped" });
    expect(await bridge.setPref("theme", "dark")).toEqual({ status: "applied" });
    expect(wire.invoke).toHaveBeenLastCalledWith(DESKTOP_PREFS_IPC.set, { key: "theme", value: "dark" });
    wire.invoke.mockResolvedValueOnce({ status: "applied" });
    expect(await bridge.removePref("theme")).toEqual({ status: "applied" });
    expect(wire.invoke).toHaveBeenLastCalledWith(DESKTOP_PREFS_IPC.set, { key: "theme", value: null });
    wire.invoke.mockResolvedValueOnce({ status: "rejected", reason: "too-large" });
    expect(await bridge.setPref("width", 280)).toEqual({ status: "rejected", reason: "too-large" });
    wire.invoke.mockResolvedValueOnce("nonsense");
    expect(await bridge.setPref("width", 280)).toEqual({ status: "rejected", reason: "invalid-response" });
    wire.invoke.mockRejectedValueOnce(new Error("no handler"));
    expect(await bridge.setPref("width", 280)).toEqual({ status: "rejected", reason: "bridge-unavailable" });
  });
});

it("does not expose the bridge, register teardown or announce paint in a sub-frame", async () => {
  Object.defineProperty(process, "isMainFrame", { configurable: true, value: false });
  const paint = vi.fn<() => void>();
  vi.stubGlobal("requestAnimationFrame", paint);
  await import("./preload.ts");
  expect(wire.cookies).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ frame: window, isMainFrame: false }));
  expect(wire.sendSync).not.toHaveBeenCalled();
  expect(wire.expose).not.toHaveBeenCalled();
  expect(window.addEventListener).not.toHaveBeenCalled();
  expect(paint).not.toHaveBeenCalled();
  expect(wire.send).not.toHaveBeenCalled();
});

it("catches peer writes during hydration and ignores a snapshot returned after unsubscribe", async () => {
  const bridge = await load();
  const change = vi.fn<() => void>();
  wire.invoke.mockResolvedValueOnce({ locale: "en" });
  const stop = bridge.subscribePreferences!({ locale: "zh" }, change);
  await vi.waitFor(() => expect(change).toHaveBeenCalledOnce());
  stop();
  const delayed = deferred();
  wire.invoke.mockReturnValueOnce(delayed.promise);
  const release = bridge.subscribePreferences!({}, change);
  release();
  delayed.resolve({ locale: "en" });
  await delayed.promise;
  expect(change).toHaveBeenCalledOnce();
});

it("ignores malformed preference subscriptions before registering native callbacks", async () => {
  const bridge = await load();
  wire.invoke.mockResolvedValue({});
  const subscribe = bridge.subscribePreferences!;
  for (const args of [
    [{}, null],
    [null, () => {}],
    [[], () => {}],
  ]) {
    Reflect.apply(subscribe, bridge, args)();
  }
  expect(wire.on).not.toHaveBeenCalled();
  expect(wire.invoke).not.toHaveBeenCalled();
});

it("samples the opener and child independently when both preloads run with the same process arguments", async () => {
  const opener = await load();
  expect(opener.visualSeed?.fixedAppearance).toBeUndefined();
  vi.resetModules();
  vi.clearAllMocks();
  wire.sendSync.mockReturnValueOnce({ record: null, pending: false, fixedAppearance: "dark" });
  const child = await load();
  expect(child.visualSeed?.fixedAppearance).toBe("dark");
  expect(wire.sendSync).toHaveBeenCalledExactlyOnceWith(DESKTOP_VISUAL_IPC.read);
});

it("samples once for prepaint, reads live pending state and classifies the application-level push", async () => {
  const bridge = await load();
  expect(bridge.visualSeed).toEqual({ record: null, pending: false });
  expect(wire.sendSync).toHaveBeenCalledExactlyOnceWith(DESKTOP_VISUAL_IPC.read);
  wire.sendSync.mockReturnValueOnce({ record: "live", pending: true });
  expect(bridge.readVisual()).toEqual({ record: "live", pending: true });
  wire.invoke
    .mockResolvedValueOnce("ok")
    .mockResolvedValueOnce("failed")
    .mockRejectedValueOnce(new Error("IPC"))
    .mockResolvedValueOnce(null);
  for (const expected of ["ok", "failed", "unavailable", "unavailable"])
    expect(await bridge.pushVisual("raw")).toBe(expected);
  expect(wire.invoke.mock.calls).toEqual(Array.from({ length: 4 }, () => [DESKTOP_VISUAL_IPC.push, "raw"]));
});
it("survives an unavailable seed and distinguishes a denied read from an empty mirror", async () => {
  wire.sendSync
    .mockImplementationOnce(() => {
      throw new Error("unavailable");
    })
    .mockReturnValueOnce(null);
  const bridge = await load();
  expect(bridge.visualSeed).toBeNull();
  expect(() => bridge.readVisual()).toThrow("Visual mirror unavailable");
  expect(bridge.readVisual()).toEqual({ record: null, pending: false });
});

it("runs only the worker cookie installer without window globals in a service-worker preload", async () => {
  const descriptor = Object.getOwnPropertyDescriptor(process, "type");
  Object.defineProperty(process, "type", { configurable: true, value: "service-worker" });
  vi.stubGlobal("window", undefined);
  try {
    await import("./preload.ts");
    expect(wire.workerCookies).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ appOrigin: "app://app", ipcRenderer: wire }),
    );
    expect(wire.cookies).not.toHaveBeenCalled();
    expect(wire.expose).not.toHaveBeenCalled();
    expect(wire.sendSync).not.toHaveBeenCalled();
    expect(wire.send).not.toHaveBeenCalled();
  } finally {
    if (descriptor) Object.defineProperty(process, "type", descriptor);
    else Reflect.deleteProperty(process, "type");
  }
});
