// @vitest-environment jsdom
import { visualRecordKernel, type VisualRecord, type Shell } from "@repo/shared";
import { render, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { createRoutesStub, RouterContextProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { visualCookie } from "~/config/visual-cookie";
import { Layout, loader } from "~/root";

import { createLoadContext } from "./app";
import { createTestContext } from "./testing";

const desktop: Shell = { kind: "desktop", platform: "darwin", osVersion: "26.1" };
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
  it("reports the web shell", () => {
    expect(loader(loaderArgs(createTestContext()))).toEqual({
      shell: { kind: "web" },
      nonce: undefined,
      managersInitialState: { visual: undefined },
    });
  });

  it("seeds desktop SSR appearance from the request cookie along with host identity", () => {
    const visual: VisualRecord = { version: 1, stamp: { t: 1, id: "a" }, preferences: { colorScheme: "light" } };
    const request = new Request("http://localhost/", {
      headers: { Cookie: visualCookie.name + "=" + encodeURIComponent(visualRecordKernel.encode(visual)) },
    });
    const context = createLoadContext(request, { shell: desktop });

    expect(loader(loaderArgs(context, request))).toEqual({
      shell: desktop,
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
  it("renders the desktop shell and platform on the server", () => {
    const context = createLoadContext(new Request("http://localhost/"), { shell: desktop });
    const data = loader(loaderArgs(context));
    const Stub = createRoutesStub([{ id: "root", path: "/", Component: () => <Layout>page</Layout> }], context);
    const html = renderToString(<Stub initialEntries={["/"]} hydrationData={{ loaderData: { root: data } }} />);
    const root = new DOMParser().parseFromString(html, "text/html").documentElement;
    expect(root.dataset.shell).toBe("desktop");
    expect(root.dataset.platform).toBe("darwin");
  });

  it("keeps host identity after hydration without preload", async () => {
    const html = renderLayout(createLoadContext(new Request("http://localhost/"), { shell: desktop }));
    await waitFor(() => expect(html.dataset.hydrated).toBe("true"));
    expect(html.dataset.shell).toBe("desktop");
    expect(html.dataset.platform).toBe("darwin");
  });
});
