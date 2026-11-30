import { desktopUserAgentToken, WEB_ENVIRONMENT } from "@repo/shared";
import { render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";

import { useAppEnvironment } from "~/managers/environment/hooks";

import { AppRoot } from "./app-root";
import { DocumentEnvironmentContext } from "./document-environment";

function Probe() {
  const environment = useAppEnvironment();
  return <output>{environment.kind === "desktop" ? environment.platform : environment.kind}</output>;
}

it("prefers the request-scoped environment when rendering on the server", () => {
  const clientUA = vi
    .spyOn(window.navigator, "userAgent", "get")
    .mockReturnValue(desktopUserAgentToken({ platform: "win32", osVersion: "10" }));
  try {
    for (const environment of [{ kind: "desktop", platform: "darwin", osVersion: "26" }, WEB_ENVIRONMENT] as const) {
      const html = renderToString(
        <DocumentEnvironmentContext.Provider value={environment}>
          <AppRoot>
            <Probe />
          </AppRoot>
        </DocumentEnvironmentContext.Provider>,
      );
      expect(html).toContain(`<output>${environment.kind === "desktop" ? "darwin" : "web"}</output>`);
    }
    expect(clientUA).not.toHaveBeenCalled();
  } finally {
    clientUA.mockRestore();
  }
});

it("reads the application product from the browser", () => {
  const ua = vi
    .spyOn(window.navigator, "userAgent", "get")
    .mockReturnValue(desktopUserAgentToken({ platform: "win32", osVersion: "10" }));
  try {
    render(
      <AppRoot>
        <Probe />
      </AppRoot>,
    );
    expect(screen.getByRole("status")).toHaveTextContent("win32");
  } finally {
    ua.mockRestore();
  }
});

it("requires AppRoot for application environment access", () => {
  expect(() => renderToString(<Probe />)).toThrow("AppRoot is required for application environment access");
});
