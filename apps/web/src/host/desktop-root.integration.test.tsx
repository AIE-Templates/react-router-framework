// @vitest-environment jsdom
import {
  desktopUserAgentToken,
  environmentFromUserAgent,
  visualRecordKernel,
  type VisualRecord,
  type AppEnvironment,
} from "@repo/shared";
import { render, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { createRoutesStub, RouterContextProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { visualCookie } from "~/config/visual-cookie";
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
describe("Layout", () => {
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
