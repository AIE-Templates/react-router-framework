import { render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { expect, it } from "vitest";

import { useAppEnvironment } from "~/managers/environment/hooks";

import { AppRoot } from "./app-root";

function Probe() {
  const { shell } = useAppEnvironment();
  return <output>{shell.kind === "desktop" ? shell.platform : shell.kind}</output>;
}

it("renders the supplied shell on the server", () => {
  const html = renderToString(
    <AppRoot shell={{ kind: "desktop", platform: "darwin", osVersion: "26" }}>
      <Probe />
    </AppRoot>,
  );
  expect(html).toContain("<output>darwin</output>");
});

it("defaults to web and follows shell updates from the root", () => {
  const { rerender } = render(
    <AppRoot>
      <Probe />
    </AppRoot>,
  );
  expect(screen.getByRole("status")).toHaveTextContent("web");
  rerender(
    <AppRoot shell={{ kind: "desktop", platform: "win32", osVersion: "10" }}>
      <Probe />
    </AppRoot>,
  );
  expect(screen.getByRole("status")).toHaveTextContent("win32");
});

it("requires AppRoot for application environment access", () => {
  expect(() => renderToString(<Probe />)).toThrow("AppRoot is required for application environment access");
});
