// @vitest-environment node
import { logger } from "@repo/server";
import { type AppEnvironment, cookieName, desktopUserAgentToken, visualRecordKernel } from "@repo/shared";
import { pino } from "pino";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiContext } from "~/lib/api";
import { loggerContext } from "~/lib/logger";
import { shellContext } from "~/platform/electron/shell";

import { createHostApp, createLoadContext, developmentShell, getHostApp } from "./app";
import { defaultPolicy } from "./csp";

const desktop: AppEnvironment = { kind: "desktop", platform: "darwin", osVersion: "26.1" };

// Supply the build that the Router Vite plugin normally generates. Both response types
// go through the real request handler and the host's load context.
vi.mock("virtual:react-router/server-build", async () => {
  const root = await import("~/root");
  const entry = await import("~/entry.server");
  return {
    ssr: true,
    basename: "/",
    routeDiscovery: { mode: "initial", manifestPath: "/__manifest" },
    future: {},
    assets: {
      url: "/manifest.js",
      entry: { module: "/entry.js", imports: [] },
      routes: { root: { id: "root", module: "/root.js", hasLoader: true } },
    },
    routes: { root: { id: "root", path: "/settings", module: root } },
    entry: { module: entry },
    unstable_apiOnly: false,
    unstable_apiServerOrigin: undefined,
    unstable_getCriticalCss: undefined,
  };
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("host app", () => {
  it("serves the API", async () => {
    const response = await getHostApp().request("/api/health");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
  });

  it("is built once, while createHostApp() builds a new one each time", () => {
    expect(getHostApp()).toBe(getHostApp());
    expect(createHostApp()).not.toBe(getHostApp());
  });

  it.each([
    ["/settings", "Mozilla/5.0", 200, "web", undefined],
    ["/missing", desktopUserAgentToken({ platform: "linux", osVersion: "6.12" }), 404, "desktop", "linux"],
  ] as const)(
    "renders the request environment and document nonce for %s",
    async (path, userAgent, status, kind, platform) => {
      const response = await createHostApp({ csp: defaultPolicy(false) }).request(path, {
        headers: { "user-agent": userAgent },
      });
      expect(response.status).toBe(status);
      const html = await response.text();
      const documentTag = html.match(/<html\b[^>]*>/)?.[0];
      expect(documentTag).toContain(`data-environment="${kind}"`);
      expect(documentTag?.match(/ data-platform="([^"]*)"/)?.[1]).toBe(platform);
      const nonce = response.headers.get("content-security-policy")?.match(/'nonce-([^']+)'/)?.[1];
      expect(nonce).toBeTruthy();
      const scripts = html.match(/<script\b[^>]*>/g) ?? [];
      expect(scripts.length).toBeGreaterThan(0);
      for (const script of scripts) expect(script).toContain(`nonce="${nonce}"`);
    },
  );

  it("leaves SSR cache headers to the application except for HEAD on a nonce document", async () => {
    const app = createHostApp({ csp: defaultPolicy(false) });
    const headers = {
      Cookie:
        cookieName("visual") +
        "=" +
        encodeURIComponent(
          visualRecordKernel.encode({ version: 1, stamp: { t: 1, id: "a" }, preferences: { direction: "rtl" } }),
        ),
    };
    for (const path of ["/settings", "/settings.data"]) {
      const response = await app.request(path, { headers });
      expect(response.status).toBe(200);
      expect(response.headers.has("cache-control")).toBe(false);
    }
    const head = await app.request("/settings", { method: "HEAD", headers });
    expect(head.status).toBe(200);
    expect(head.headers.get("cache-control")).toBe("no-store");
  });

  it("runs middleware from `extend` after the API and before React Router", async () => {
    const seen: string[] = [];
    const app = createHostApp({
      extend: (host) => {
        host.use(async (c, next) => {
          seen.push(c.req.path);
          await next();
        });
        host.get("/extra", (c) => c.text("extra"));
      },
    });

    expect(await (await app.request("/extra")).text()).toBe("extra");
    // The API answered first, so the middleware never saw it.
    expect(await (await app.request("/api/health")).json()).toEqual({ status: "ok" });
    expect(seen).toEqual(["/extra"]);
  });
});

describe("developmentShell", () => {
  const env = { WEB_SHELL: "desktop", WEB_SHELL_PLATFORM: "darwin", WEB_SHELL_OS_VERSION: "26.1" };

  it("reads WEB_SHELL* in development, for the desktop dev script", () => {
    expect(developmentShell(env, true)).toEqual({ kind: "desktop", platform: "darwin", osVersion: "26.1" });
    expect(developmentShell({}, true)).toEqual({ kind: "web" });
  });

  it("ignores WEB_SHELL* outside development, so a build never bakes in the desktop shell", () => {
    expect(developmentShell(env, false)).toEqual({ kind: "web" });
  });
});

describe("createLoadContext", () => {
  it("gives loaders the configured shell, defaulting to web", () => {
    const web = createLoadContext(new Request("https://example.com/"));
    expect(web.get(shellContext)).toEqual({ kind: "web" });

    const context = createLoadContext(new Request("https://example.com/"), { shell: desktop });
    expect(context.get(shellContext)).toBe(desktop);
  });

  it("gives loaders a client that calls the API in-process, under the request's ID", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const context = createLoadContext(new Request("https://example.com/page"), { requestId: "req-1" });

    const response = await context.get(apiContext).api.health.$get();

    expect(await response.json()).toEqual({ status: "ok" });
    expect(response.headers.get("x-request-id")).toBe("req-1");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("gives loaders the request's logger, or the app's", () => {
    const requestLogger = pino({ level: "silent" });

    expect(createLoadContext(new Request("https://example.com/"), { logger: requestLogger }).get(loggerContext)).toBe(
      requestLogger,
    );
    expect(createLoadContext(new Request("https://example.com/")).get(loggerContext)).toBe(logger);
  });
});
