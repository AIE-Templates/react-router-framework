import type { WindowChromeBridge, DesktopWindowState, OverlayAppearanceResult } from "@repo/shared";
import { describe, expect, it, vi } from "vitest";

import { createChromeAdapter } from "./runtime";

function bridge() {
  let listener: ((state: DesktopWindowState) => void) | undefined;
  const release = vi.fn<() => void>();
  const value: WindowChromeBridge = {
    platform: "darwin",
    version: "1",
    bootstrap: {
      protocolVersion: 1,
      shell: { kind: "desktop", platform: "darwin", osVersion: "26" },
      mode: "native-overlay",
    },
    subscribeWindowState: vi.fn<WindowChromeBridge["subscribeWindowState"]>((next) => {
      listener = next;
      return release;
    }),
    declareOverlayAppearance: vi.fn<WindowChromeBridge["declareOverlayAppearance"]>(async () => ({
      status: "applied",
      appearance: { color: "#ffffff" },
    })),
  };
  return {
    value,
    release,
    emit: (revision: number, fullscreen = false) =>
      listener?.({ revision, focused: true, maximized: false, fullscreen }),
  };
}

describe("document window chrome runtime", () => {
  it("preserves initial mode and fullscreen facts without requiring a host request protocol", () => {
    const runtime = createChromeAdapter({
      shell: { kind: "desktop", platform: "darwin", osVersion: "26" },
      mode: "native-overlay",
      fullscreen: true,
    });
    expect(runtime.getServerSnapshot().chrome).toMatchObject({ mode: "native-overlay", fullscreen: true });
    runtime.connect(bridge().value);
    expect(runtime.getSnapshot().chrome.diagnostic).toBeUndefined();
  });

  it("keeps the server seed stable and retires it on disconnect", () => {
    const adapter = createChromeAdapter({ fullscreen: true });
    const server = adapter.getServerSnapshot();
    const first = bridge();
    const stop = adapter.connect(first.value);
    const waiting = adapter.getSnapshot();
    expect(adapter.getSnapshot()).toBe(waiting);
    expect(waiting.chrome.fullscreen).toBe(true);
    first.emit(1);
    expect(adapter.getSnapshot().chrome.fullscreen).toBe(false);
    stop();
    expect(adapter.getSnapshot().chrome.fullscreen).toBeUndefined();
    const next = bridge();
    adapter.connect(next.value);
    first.emit(2, true);
    expect(adapter.getSnapshot().chrome.fullscreen).toBeUndefined();
    next.emit(1, true);
    expect(adapter.getSnapshot().chrome.fullscreen).toBe(true);
    expect(adapter.getServerSnapshot()).toBe(server);
    expect(server.chrome.fullscreen).toBe(true);
  });

  it.each(["darwin", "win32", "linux"] as const)("reports live overlay capability on %s", (platform) => {
    const runtime = createChromeAdapter();
    const host = bridge().value;
    const stop = runtime.connect({
      ...host,
      bootstrap: {
        protocolVersion: 1,
        mode: "native-overlay",
        shell: { kind: "desktop", platform, osVersion: "test" },
      },
    });
    expect(runtime.getSnapshot().chrome.canSetOverlayAppearance).toBe(platform !== "darwin");
    stop();
    expect(runtime.getSnapshot().chrome.canSetOverlayAppearance).toBe(false);
  });

  it("lets preload replace mismatched SSR facts and reports only differing field names", () => {
    const runtime = createChromeAdapter({ shell: { kind: "desktop", platform: "win32", osVersion: "10" } });
    runtime.connect(bridge().value);
    expect(runtime.getSnapshot()).toMatchObject({
      shell: { platform: "darwin", osVersion: "26" },
      chrome: {
        mode: "native-overlay",
        diagnostic: "host-mismatch",
        diagnosticFields: ["platform", "osVersion", "mode"],
      },
    });
  });

  it("keeps the serialized identity until connect and retains the server snapshot", () => {
    const runtime = createChromeAdapter();
    const initial = runtime.getServerSnapshot();
    const host = bridge();
    expect(runtime.getSnapshot().shell.kind).toBe("web");
    runtime.connect(host.value);
    expect(runtime.getSnapshot()).toMatchObject({
      shell: { kind: "desktop" },
      chrome: {
        enhancement: "available",
        mode: "native-overlay",
      },
    });
    expect(runtime.getServerSnapshot()).toBe(initial);
    expect(initial.shell.kind).toBe("web");
  });

  it("does not call invalid or ordinary web bridges and reports unsupported writes", async () => {
    const runtime = createChromeAdapter();
    const host = bridge();
    runtime.connect({ ...host.value, bootstrap: null });
    expect(host.value.subscribeWindowState).not.toHaveBeenCalled();
    expect(runtime.getSnapshot().chrome).toMatchObject({ enhancement: "unavailable", diagnostic: "invalid-bootstrap" });
    expect(await runtime.declareOverlayAppearance("shell", { color: "#ffffff" })).toMatchObject({
      status: "unsupported",
    });
    runtime.connect(undefined);
    expect(runtime.getSnapshot().shell.kind).toBe("web");
  });

  it("rejects a bridge missing the window-scoped declaration method before subscribing", () => {
    const runtime = createChromeAdapter();
    const host = bridge();
    Reflect.deleteProperty(host.value, "declareOverlayAppearance");
    runtime.connect(host.value);
    expect(runtime.getSnapshot().chrome).toMatchObject({ enhancement: "unavailable", diagnostic: "invalid-bootstrap" });
    expect(host.value.subscribeWindowState).not.toHaveBeenCalled();
  });

  it("drops stale revisions and old document callbacks, resets revision on reconnect, and releases subscriptions", () => {
    const runtime = createChromeAdapter();
    const old = bridge();
    const notify = vi.fn<() => void>();
    const unsubscribe = runtime.subscribe(notify);
    const stop = runtime.connect(old.value);
    old.emit(10);
    old.emit(9);
    expect(runtime.getSnapshot().chrome.windowState?.revision).toBe(10);
    stop();
    expect(old.release).toHaveBeenCalledOnce();
    const current = bridge();
    runtime.connect(current.value);
    expect(runtime.getSnapshot().chrome.windowState).toBeUndefined();
    current.emit(1);
    old.emit(20);
    expect(runtime.getSnapshot().chrome.windowState?.revision).toBe(1);
    unsubscribe();
    notify.mockClear();
    current.emit(2);
    expect(notify).not.toHaveBeenCalled();
  });

  it("keeps a failed bridge unavailable without blocking the initial document", () => {
    const runtime = createChromeAdapter({ shell: { kind: "desktop", platform: "win32", osVersion: "10" } });
    const host = bridge();
    host.value.subscribeWindowState = () => {
      throw new Error("disconnected");
    };
    expect(() => runtime.connect(host.value)).not.toThrow();
    expect(runtime.getSnapshot().chrome).toMatchObject({ enhancement: "unavailable", diagnostic: "bridge-failed" });
  });
});

it.each(["direct", "cached wrapper"])("preserves declaration order across remounts with a %s bridge", async (kind) => {
  const host = bridge();
  let acceptedRevision = 0;
  host.value.declareOverlayAppearance = async ({ revision, appearance }) => {
    if (revision <= acceptedRevision) return { status: "rejected", reason: "stale-declaration" };
    acceptedRevision = revision;
    return { status: "applied", appearance: appearance ?? { height: 48 } };
  };
  const documentBridge = kind === "direct" ? host.value : { ...host.value };
  const first = createChromeAdapter();
  const disconnect = first.connect(documentBridge);
  await first.declareOverlayAppearance("first", { height: 40 });
  await first.declareOverlayAppearance("first", null);
  disconnect();
  const replacement = createChromeAdapter();
  const release = replacement.connect(documentBridge);
  expect(await replacement.declareOverlayAppearance("replacement", { height: 50 })).toMatchObject({
    status: "applied",
  });
  release();
});

it("makes old connection cleanup harmless after a newer connection has taken over", () => {
  const runtime = createChromeAdapter();
  const first = bridge();
  const stopFirst = runtime.connect(first.value);
  const second = bridge();
  const stopSecond = runtime.connect(second.value);
  stopFirst();
  stopFirst();
  second.emit(1);
  expect(runtime.getSnapshot().chrome).toMatchObject({ enhancement: "available", windowState: { revision: 1 } });
  expect(second.release).not.toHaveBeenCalled();
  stopSecond();
  expect(second.release).toHaveBeenCalledOnce();
  expect(runtime.getSnapshot().chrome).toMatchObject({ enhancement: "unavailable", windowState: undefined });
});

it("contains a bridge cleanup failure and permits a fresh connection", () => {
  const runtime = createChromeAdapter();
  const host = bridge();
  host.release.mockImplementationOnce(() => {
    throw new Error("bridge lost during cleanup");
  });
  const stop = runtime.connect(host.value);
  expect(stop).not.toThrow();
  expect(runtime.getSnapshot().chrome).toMatchObject({ enhancement: "unavailable", diagnostic: "bridge-failed" });
  runtime.connect(bridge().value);
  expect(runtime.getSnapshot().chrome).toMatchObject({ enhancement: "available", diagnostic: undefined });
});

it("releases a submitted owner even while its declaration response is still pending", async () => {
  const runtime = createChromeAdapter();
  const host = bridge();
  let finish!: (result: OverlayAppearanceResult) => void;
  const applied: OverlayAppearanceResult = { status: "applied", appearance: { height: 40 } };
  const declare = vi
    .fn<NonNullable<WindowChromeBridge["declareOverlayAppearance"]>>()
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValue(applied);
  host.value.declareOverlayAppearance = declare;
  const stop = runtime.connect(host.value);
  const result = runtime.declareOverlayAppearance("shell", { height: 40 });
  stop();
  expect(declare).toHaveBeenCalledTimes(2);
  expect(declare).toHaveBeenLastCalledWith({ owner: "shell", revision: 2, appearance: null });
  finish(applied);
  expect(await result).toEqual({ status: "rejected", reason: "desktop-document-changed" });
});

it("clears diagnosticFields after host-mismatch across subsequent disconnect and failure transitions", () => {
  const disconnected = createChromeAdapter({ shell: { kind: "desktop", platform: "win32", osVersion: "10" } });
  disconnected.connect(bridge().value);
  expect(disconnected.getSnapshot().chrome).toMatchObject({
    diagnostic: "host-mismatch",
    diagnosticFields: ["platform", "osVersion", "mode"],
  });
  disconnected.connect(undefined);
  expect(disconnected.getSnapshot().chrome.diagnostic).toBeUndefined();
  expect(disconnected.getSnapshot().chrome.diagnosticFields).toBeUndefined();

  const invalid = createChromeAdapter({ shell: { kind: "desktop", platform: "win32", osVersion: "10" } });
  invalid.connect(bridge().value);
  invalid.connect({ ...bridge().value, bootstrap: null });
  expect(invalid.getSnapshot().chrome.diagnostic).toBe("invalid-bootstrap");
  expect(invalid.getSnapshot().chrome.diagnosticFields).toBeUndefined();

  const cleanupFailed = createChromeAdapter({ shell: { kind: "desktop", platform: "win32", osVersion: "10" } });
  const first = bridge();
  first.release.mockImplementationOnce(() => {
    throw new Error("cleanup failed");
  });
  const stop = cleanupFailed.connect(first.value);
  stop();
  expect(cleanupFailed.getSnapshot().chrome.diagnostic).toBe("bridge-failed");
  expect(cleanupFailed.getSnapshot().chrome.diagnosticFields).toBeUndefined();

  const subscribeFailed = createChromeAdapter({ shell: { kind: "desktop", platform: "win32", osVersion: "10" } });
  subscribeFailed.connect(bridge().value);
  const failing = bridge();
  failing.value.subscribeWindowState = () => {
    throw new Error("subscribe failed");
  };
  subscribeFailed.connect(failing.value);
  expect(subscribeFailed.getSnapshot().chrome.diagnostic).toBe("bridge-failed");
  expect(subscribeFailed.getSnapshot().chrome.windowState).toBeUndefined();
  expect(subscribeFailed.getSnapshot().chrome.diagnosticFields).toBeUndefined();
});

it("keeps notifying subscribers and following the host when an available listener throws", () => {
  const adapter = createChromeAdapter();
  const host = bridge();
  const error = new Error("subscriber failed");
  const off = adapter.subscribe(
    vi.fn<() => void>().mockImplementationOnce(() => {
      throw error;
    }),
  );
  const notified = vi.fn<() => void>();
  const offNext = adapter.subscribe(notified);
  const report = vi.spyOn(globalThis, "queueMicrotask").mockImplementation(() => {});
  try {
    const stop = adapter.connect(host.value);
    expect(notified).toHaveBeenCalledOnce();
    expect(report).toHaveBeenCalledOnce();
    expect(report.mock.calls[0][0]).toThrow(error);
    host.emit(1, true);
    expect(adapter.getSnapshot().chrome).toMatchObject({
      enhancement: "available",
      fullscreen: true,
      diagnostic: undefined,
    });
    stop();
    expect(host.release).toHaveBeenCalledOnce();
  } finally {
    report.mockRestore();
    off();
    offNext();
  }
});

it("publishes a single bridge-failed state when subscribeWindowState throws", () => {
  const adapter = createChromeAdapter();
  const host = bridge();
  host.value.subscribeWindowState = () => {
    throw new Error("subscribe failed");
  };
  const states: Array<{ enhancement: string; diagnostic?: string }> = [];
  const unsubscribe = adapter.subscribe(() => {
    const { enhancement, diagnostic } = adapter.getSnapshot().chrome;
    states.push({ enhancement, diagnostic });
  });
  adapter.connect(host.value);
  unsubscribe();
  expect(states).toEqual([
    { enhancement: "available", diagnostic: undefined },
    { enhancement: "unavailable", diagnostic: "bridge-failed" },
  ]);
});

it.each(["available", "state", "throw after state"] as const)(
  "preserves the replacement subscription when reconnected during %s",
  (trigger) => {
    const adapter = createChromeAdapter();
    const first = bridge();
    const next = bridge();
    const subscribe = vi.fn<WindowChromeBridge["subscribeWindowState"]>((listener) => {
      listener({ revision: 1, fullscreen: false, focused: true, maximized: false });
      if (trigger === "throw after state") throw new Error("retired subscription failed");
      return first.release;
    });
    first.value.subscribeWindowState = subscribe;
    let stopNext: (() => void) | undefined;
    const off = adapter.subscribe(() => {
      const { enhancement, windowState } = adapter.getSnapshot().chrome;
      if (enhancement === "available" && (trigger === "available" || windowState)) {
        off();
        stopNext = adapter.connect(next.value);
      }
    });
    const stopFirst = adapter.connect(first.value);
    stopFirst();
    expect(subscribe).toHaveBeenCalledTimes(trigger === "available" ? 0 : 1);
    expect(first.release).toHaveBeenCalledTimes(trigger === "state" ? 1 : 0);
    next.emit(3, true);
    expect(adapter.getSnapshot().chrome).toMatchObject({ enhancement: "available", fullscreen: true });
    stopNext!();
    expect(next.release).toHaveBeenCalledOnce();
  },
);

it("gives each registration its own lifetime and defers registrations made during notification", () => {
  const adapter = createChromeAdapter();
  const listener = vi.fn<() => void>();
  const off = adapter.subscribe(listener);
  const offOther = adapter.subscribe(listener);
  off();
  let calls = 0;
  let stop = adapter.subscribe(function again() {
    calls++;
    stop();
    if (calls < 4) stop = adapter.subscribe(again);
  });
  adapter.connect(undefined);
  expect(listener).toHaveBeenCalledOnce();
  expect(calls).toBe(1);
  offOther();
  adapter.connect(undefined);
  expect(calls).toBe(2);
  expect(listener).toHaveBeenCalledOnce();
  stop();
});

it("reports a failed state handshake, clears the seed and ignores stale failure notifications", () => {
  const adapter = createChromeAdapter({ fullscreen: true });
  const first = bridge();
  adapter.connect(first.value);
  const failed = vi.mocked(first.value.subscribeWindowState).mock.calls[0][1];
  expect(failed).toBeTypeOf("function");
  failed!();
  expect(first.release).toHaveBeenCalledOnce();
  expect(adapter.getSnapshot().chrome).toMatchObject({
    enhancement: "unavailable",
    diagnostic: "bridge-failed",
    fullscreen: undefined,
  });
  const next = bridge();
  adapter.connect(next.value);
  next.emit(1, false);
  failed!();
  expect(adapter.getSnapshot().chrome).toMatchObject({ enhancement: "available", fullscreen: false });
});

it.each(["same connection", "new module"] as const)("recovers a failed release on takeover in the %s", async (kind) => {
  const original = createChromeAdapter();
  const host = bridge();
  let revision = 0;
  let held: string | undefined;
  let fail = false;
  host.value.declareOverlayAppearance = async (request) => {
    if (request.revision <= revision) return { status: "rejected", reason: "stale-declaration" };
    revision = request.revision;
    if (request.appearance && held && held !== request.owner)
      return { status: "rejected", reason: "appearance-owner-conflict" };
    if (!request.appearance && fail) throw new Error("release unavailable");
    if (request.appearance) held = request.owner;
    else if (held === request.owner) held = undefined;
    return { status: "applied", appearance: request.appearance ?? {} };
  };
  const stop = original.connect(host.value);
  await original.declareOverlayAppearance("first", { height: 48 });
  expect(await original.declareOverlayAppearance("other", { height: 50 })).toMatchObject({
    reason: "appearance-owner-conflict",
  });
  fail = true;
  expect(await original.declareOverlayAppearance("first", null)).toMatchObject({ status: "rejected" });
  let next = original;
  if (kind === "new module") {
    stop();
    vi.resetModules();
    next = (await import("./runtime")).createChromeAdapter();
    next.connect(host.value);
  }
  fail = false;
  expect(await next.declareOverlayAppearance("next", { height: 40 })).toMatchObject({ status: "applied" });
  expect(held).toBe("next");
});

it("does not replay a superseded appearance when a handoff retry completes late", async () => {
  const adapter = createChromeAdapter();
  const host = bridge();
  const write = vi.mocked(host.value.declareOverlayAppearance);
  adapter.connect(host.value);
  await adapter.declareOverlayAppearance("first", { height: 48 });
  write.mockRejectedValueOnce(new Error("release failed"));
  await adapter.declareOverlayAppearance("first", null);
  let finish!: (result: OverlayAppearanceResult) => void;
  const retry = new Promise<void>((started) => {
    write.mockResolvedValueOnce({ status: "rejected", reason: "appearance-owner-conflict" }).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
          started();
        }),
    );
  });
  const takeover = adapter.declareOverlayAppearance("next", { height: 40 });
  await retry;
  await adapter.declareOverlayAppearance("next", { height: 50 });
  finish({ status: "applied", appearance: {} });
  await takeover;
  expect(write).toHaveBeenLastCalledWith(expect.objectContaining({ owner: "next", appearance: { height: 50 } }));
});

it.each([
  ["invalid-appearance", false],
  ["untrusted-sender", false],
  ["stale-document", false],
  ["invalid-appearance", true],
] as const)(
  "keeps %s releases out of another owner's handoff (transient first: %s)",
  async (reason, transientFirst) => {
    const adapter = createChromeAdapter();
    const host = bridge();
    let badCalls = 0;
    let held: string | undefined;
    let releaseUnavailable = true;
    host.value.declareOverlayAppearance = async ({ owner, appearance }) => {
      if (owner === "bad owner!") {
        badCalls++;
        return { status: "rejected", reason: transientFirst && badCalls === 1 ? "bridge-unavailable" : reason };
      }
      if (appearance && held && held !== owner) return { status: "rejected", reason: "appearance-owner-conflict" };
      if (!appearance && releaseUnavailable) return { status: "rejected", reason: "native-update-failed" };
      held = appearance ? owner : undefined;
      return { status: "applied", appearance: appearance ?? {} };
    };
    const stop = adapter.connect(host.value);
    try {
      await adapter.declareOverlayAppearance("first", { height: 48 });
      expect(await adapter.declareOverlayAppearance("bad owner!", null)).toMatchObject({
        reason: transientFirst ? "bridge-unavailable" : reason,
      });
      expect(await adapter.declareOverlayAppearance("first", null)).toMatchObject({ reason: "native-update-failed" });
      releaseUnavailable = false;
      expect(await adapter.declareOverlayAppearance("next", { height: 40 })).toMatchObject({ status: "applied" });
      expect(held).toBe("next");
      expect(badCalls).toBe(transientFirst ? 2 : 1);
      await adapter.declareOverlayAppearance("bad owner!", null);
    } finally {
      releaseUnavailable = false;
      stop();
    }
    expect(badCalls).toBe(transientFirst ? 3 : 2);
  },
);
