import { desktopUserAgentToken } from "@repo/shared";
import { render, waitFor } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Layout } from "./root";

afterEach(() => {
  vi.restoreAllMocks();
  for (const name of Object.keys(document.documentElement.dataset)) delete document.documentElement.dataset[name];
});

// React renders <html> as the document's own element, so the attributes land on documentElement.
function renderLayout(page = <main>page</main>) {
  // <html> inside the test container is invalid nesting, which React reports.
  vi.spyOn(console, "error").mockImplementation(() => {});
  // ScrollRestoration scrolls, which jsdom does not implement.
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const Stub = createRoutesStub([{ id: "root", path: "/", Component: () => <Layout>{page}</Layout> }]);
  return render(<Stub initialEntries={["/"]} />);
}

describe("Layout", () => {
  it("keeps inline safety and the web environment available without root data", () => {
    renderLayout(<main>Root error fallback</main>);
    expect(document.documentElement.dataset.environment).toBe("web");
    expect(document.documentElement.dataset.platform).toBeUndefined();
    expect(document.querySelector("#window-chrome-safety")?.textContent).toContain("env(titlebar-area-height,0px)");
    expect(document.querySelector(".root-frame > .root-chrome-fallback [data-window-drag]")).not.toBeNull();
    expect(document.querySelector(".root-content main")).toHaveTextContent("Root error fallback");
  });

  it("renders the desktop environment and platform without root loader data", () => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(
      desktopUserAgentToken({ platform: "win32", osVersion: "10" }),
    );
    renderLayout(<main>Workspace</main>);
    expect(document.documentElement.dataset.environment).toBe("desktop");
    expect(document.documentElement.dataset.platform).toBe("win32");
  });

  it("marks the document as hydrated once the client code ran", async () => {
    renderLayout();

    await waitFor(() => expect(document.documentElement.dataset.hydrated).toBe("true"));
  });
});
