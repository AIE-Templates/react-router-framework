// @vitest-environment jsdom
import { runInNewContext } from "node:vm";

import { useMantineColorScheme } from "@mantine/core";
import {
  desktopUserAgentToken,
  environmentFromUserAgent,
  visualRecordKernel,
  type DesktopBridge,
  type VisualRecord,
  type AppEnvironment,
} from "@repo/shared";
import { act, render, waitFor } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { createRoutesStub, RouterContextProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { visualCookie } from "~/config/visual-cookie";
import { writeVisualCookie } from "~/managers/visual/cookie";
import { DocumentEnvironmentContext } from "~/providers/document-environment";
import { Layout, loader } from "~/root";

import { createLoadContext } from "./app";
import { createTestContext } from "./testing";

const desktop: AppEnvironment = { kind: "desktop", platform: "darwin", osVersion: "26.1" };
function loaderArgs(
  context: RouterContextProvider,
  request = new Request("http://localhost/"),
): Parameters<typeof loader>[0] {
  const url = new URL(request.url);
  return { context, request, url, params: {}, pattern: "/" };
}

afterEach(() => {
  delete window.desktop;
  vi.restoreAllMocks();
  for (const name of Object.keys(document.documentElement.dataset)) delete document.documentElement.dataset[name];
});

describe("root loader", () => {
  it("returns only the nonce and visual seed for the web host", () => {
    expect(loader(loaderArgs(createTestContext()))).toEqual({
      nonce: undefined,
      managersInitialState: { visual: undefined },
    });
  });

  it("seeds desktop SSR appearance from the request cookie", () => {
    const visual: VisualRecord = { version: 1, stamp: { t: 1, id: "a" }, preferences: { colorScheme: "light" } };
    const request = new Request("http://localhost/", {
      headers: {
        Cookie: visualCookie.name + "=" + encodeURIComponent(visualRecordKernel.encode(visual)),
        "user-agent": desktopUserAgentToken(desktop),
      },
    });
    const context = createLoadContext(request);

    expect(loader(loaderArgs(context, request))).toEqual({
      nonce: undefined,
      managersInitialState: { visual },
    });
  });
});

// React renders <html> as the document's own element, so the attributes land on documentElement.
function renderLayout(context: RouterContextProvider) {
  // <html> inside the test container is invalid nesting, which React reports.
  vi.spyOn(console, "error").mockImplementation(() => {});
  // ScrollRestoration scrolls, which jsdom does not implement.
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const Stub = createRoutesStub(
    [
      {
        id: "root",
        path: "/",
        loader,
        Component: () => <Layout>page</Layout>,
        HydrateFallback: () => null,
      },
    ],
    context,
  );
  render(<Stub initialEntries={["/"]} />);
  return document.documentElement;
}

function MantineScheme() {
  return <output>{useMantineColorScheme().colorScheme}</output>;
}

describe("Layout", () => {
  it("hydrates the global light scheme into a fixed dark Electron window without reverting prepaint", async () => {
    const raw = visualRecordKernel.encode({
      version: 1,
      stamp: { t: 1, id: "a" },
      preferences: { colorScheme: "light" },
    });
    const userAgent = desktopUserAgentToken(desktop);
    const request = new Request("http://localhost/", {
      headers: { Cookie: visualCookie.name + "=" + encodeURIComponent(raw), "user-agent": userAgent },
    });
    const data = loader(loaderArgs(createLoadContext(request), request));
    const Stub = createRoutesStub([
      {
        id: "root",
        path: "/",
        Component: () => (
          <Layout>
            <MantineScheme />
          </Layout>
        ),
      },
    ]);
    const app = <Stub initialEntries={["/"]} hydrationData={{ loaderData: { root: data } }} />;
    const serverHtml = renderToString(
      <DocumentEnvironmentContext.Provider value={environmentFromUserAgent(request.headers.get("user-agent"))}>
        {app}
      </DocumentEnvironmentContext.Provider>,
    );
    const html = new DOMParser().parseFromString(serverHtml, "text/html");
    expect(html.documentElement.dataset.environment).toBe("desktop");
    expect(html.querySelector("output")?.textContent).toBe("light");
    expect(html.documentElement.dataset.mantineColorScheme).toBe("light");

    const original = document.documentElement;
    let root: ReturnType<typeof hydrateRoot> | undefined;
    try {
      document.replaceChild(document.importNode(html.documentElement, true), original);
      vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(userAgent);
      writeVisualCookie(window, raw);
      // Preload returns the window's fixed appearance on every live read, as in the document-start seed.
      const seed = { record: raw, pending: false, fixedAppearance: "dark" as const };
      const pushVisual = vi.fn<DesktopBridge["pushVisual"]>(async () => "ok");
      window.desktop = {
        platform: "darwin",
        version: "1",
        visualSeed: seed,
        readVisual: () => seed,
        pushVisual,
      };
      runInNewContext(document.querySelector("[data-visual-init]")!.textContent, { window, document });
      const htmlRoot = document.documentElement;
      expect(htmlRoot.dataset.colorScheme).toBe("dark");
      expect(htmlRoot.dataset.mantineColorScheme).toBe("dark");
      const writes = vi.spyOn(htmlRoot, "setAttribute");
      const recover = vi.fn<(error: unknown) => void>();
      vi.spyOn(window, "scrollTo").mockImplementation(() => {});
      await act(async () => {
        root = hydrateRoot(document, app, { onRecoverableError: recover });
      });
      expect(recover).not.toHaveBeenCalled();
      expect(htmlRoot.dataset.environment).toBe("desktop");
      expect(document.querySelector("output")).toHaveTextContent("dark");
      expect(
        writes.mock.calls.filter(
          ([name, value]) => (name === "data-color-scheme" || name === "data-mantine-color-scheme") && value !== "dark",
        ),
      ).toEqual([]);
      expect(window.frameworkVisualBootstrap?.record?.preferences.colorScheme).toBe("light");
      expect(pushVisual).not.toHaveBeenCalled();
    } finally {
      await act(async () => root?.unmount());
      document.replaceChild(original, document.documentElement);
      delete window.frameworkVisualBootstrap;
      localStorage.clear();
      document.cookie = visualCookie.name + "=; Path=/; Max-Age=0";
    }
  });

  it("renders the desktop environment and platform from the request UA", () => {
    const request = new Request("http://localhost/", { headers: { "user-agent": desktopUserAgentToken(desktop) } });
    const context = createLoadContext(request);
    const data = loader(loaderArgs(context, request));
    const Stub = createRoutesStub([{ id: "root", path: "/", Component: () => <Layout>page</Layout> }], context);
    const html = renderToString(
      <DocumentEnvironmentContext.Provider value={environmentFromUserAgent(request.headers.get("user-agent"))}>
        <Stub initialEntries={["/"]} hydrationData={{ loaderData: { root: data } }} />
      </DocumentEnvironmentContext.Provider>,
    );
    const root = new DOMParser().parseFromString(html, "text/html").documentElement;
    expect(root.dataset.environment).toBe("desktop");
    expect(root.dataset.platform).toBe("darwin");
  });

  it("reads the desktop environment from the browser UA without preload", async () => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(desktopUserAgentToken(desktop));
    const html = renderLayout(createLoadContext(new Request("http://localhost/")));
    await waitFor(() => expect(html.dataset.hydrated).toBe("true"));
    expect(html.dataset.environment).toBe("desktop");
    expect(html.dataset.platform).toBe("darwin");
  });
});
