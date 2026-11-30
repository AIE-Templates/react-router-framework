import type { Page } from "@playwright/test";
import { DESKTOP_PLATFORMS, desktopUserAgentToken } from "@repo/shared";

import { expect, test, waitForApp, windowControlsInset } from "./desktop.ts";

// What a driver adds over the in-app smoke (DESKTOP_SMOKE=1): real input events, reloads and
// navigations made from outside the page, and the window as the main process sees it.

test("the home page loads over app:// as the hydrated desktop document", async ({ desktop: { app, page } }) => {
  expect(page.url()).toBe("app://app/");
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-environment", "desktop");
  await expect(html).toHaveAttribute("data-platform", process.platform);
  await expect(html).toHaveAttribute("data-hydrated", "true");
  const platform = DESKTOP_PLATFORMS.find((supported) => supported === process.platform);
  if (!platform) throw new Error("Unsupported desktop platform");
  const osVersion = await app.evaluate(() => process.getSystemVersion());
  expect(await page.evaluate(() => navigator.userAgent)).toContain(
    ` ${desktopUserAgentToken({ platform, osVersion })}`,
  );
});

test("a reload serves and hydrates the document again", async ({ desktop: { page } }) => {
  await page.evaluate(() => Reflect.set(window, "e2eBeforeReload", true));
  await page.reload();
  await waitForApp(page);
  expect(await page.evaluate(() => Reflect.get(window, "e2eBeforeReload"))).toBeUndefined();
  expect(await page.evaluate(() => window.desktop?.platform)).toBe(process.platform);
});

test("a custom layout can own native clearance independently of its drag region", async ({ desktop: { page } }) => {
  await page.goto("app://app/no-such-page");
  await waitForApp(page);
  const fallback = page.locator(".root-chrome-fallback");
  const handle = await page.locator(".root-content").evaluateHandle((content) => {
    const wrapper = document.createElement("section");
    const surface = document.createElement("header");
    surface.setAttribute("data-window-drag", "");
    wrapper.append(surface);
    content.append(wrapper);
    return wrapper;
  });
  try {
    await expect(fallback).not.toHaveCSS("display", "none");
    await handle.evaluate((el) => el.firstElementChild!.setAttribute("data-window-safe-area-owner", ""));
    await expect(fallback).toHaveCSS("display", "none");
    await handle.evaluate((el) => {
      el.hidden = true;
    });
    await expect(fallback).not.toHaveCSS("display", "none");
    await handle.evaluate((el) => {
      el.hidden = false;
    });
    await expect(fallback).toHaveCSS("display", "none");
  } finally {
    await handle.evaluate((el) => el.remove());
    await handle.dispose();
  }
  await expect(fallback).not.toHaveCSS("display", "none");
});

function startPendingRequest(page: Page, owner: "old" | "new") {
  return page.evaluateHandle((body) => {
    const controller = new AbortController();
    const reply = fetch("/__e2e/reload/request", { method: "POST", body, signal: controller.signal })
      .then(async (response) => ({ status: response.status, body: await response.text() }))
      .catch((error: Error) => ({ error: error.name }));
    return { reply, abort: () => controller.abort() };
  }, owner);
}

function pendingState(page: Page) {
  return page.evaluate(async () => (await fetch("/__e2e/reload/pending")).json());
}

function releasePendingRequest(page: Page, owner: "old" | "new") {
  return page.evaluate(async (url) => (await fetch(url, { method: "POST" })).status, `/__e2e/reload/release/${owner}`);
}

test("a request after reload gets its own response when the old request finishes first", async ({
  desktop: { page },
}) => {
  await startPendingRequest(page, "old");
  await expect.poll(() => pendingState(page)).toEqual({ old: "waiting" });
  await page.reload();
  await waitForApp(page);
  const current = await startPendingRequest(page, "new");
  await expect.poll(() => pendingState(page)).toEqual({ old: "aborted", new: "waiting" });

  expect(await releasePendingRequest(page, "old")).toBe(204);
  await expect.poll(() => pendingState(page)).toEqual({ new: "waiting" });
  expect(await releasePendingRequest(page, "new")).toBe(204);
  expect(await current.evaluate(({ reply }) => reply)).toEqual({ status: 200, body: "new" });
});

test("cancelling one of two same-URL requests before headers aborts only its utility signal", async ({
  desktop: { page },
}) => {
  const first = await startPendingRequest(page, "old");
  const second = await startPendingRequest(page, "new");
  await expect.poll(() => pendingState(page)).toEqual({ old: "waiting", new: "waiting" });
  await first.evaluate(({ abort }) => abort());
  expect(await first.evaluate(({ reply }) => reply)).toEqual({ error: "AbortError" });
  await expect.poll(() => pendingState(page)).toEqual({ old: "aborted", new: "waiting" });
  expect(await releasePendingRequest(page, "old")).toBe(204);
  expect(await releasePendingRequest(page, "new")).toBe(204);
  expect(await second.evaluate(({ reply }) => reply)).toEqual({ status: 200, body: "new" });
});

test("an unknown path renders the 404 page, and the app recovers from it", async ({ desktop: { page } }) => {
  const response = await page.goto("app://app/no-such-page");
  expect(response?.status()).toBe(process.env.SSR === "false" ? 200 : 404);
  await waitForApp(page);
  await expect(page.getByRole("heading", { name: "404" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-environment", "desktop");
  await expect(page.locator("html")).toHaveAttribute("data-platform", process.platform);
  await page.goto("app://app/");
  await waitForApp(page);
});

test("API calls from the page reach the server with a request ID", async ({ desktop: { page } }) => {
  const result = await page.evaluate(async () => {
    const health = await fetch("/api/health");
    const missing = await fetch("/api/no-such-route");
    return {
      status: health.status,
      body: (await health.json()) as unknown,
      requestId: health.headers.get("x-request-id"),
      missingStatus: missing.status,
      missingType: missing.headers.get("content-type"),
    };
  });
  expect(result).toMatchObject({ status: 200, body: { status: "ok" }, missingStatus: 404 });
  expect(result.requestId).toMatch(/^[\w-]{8,}$/);
  expect(result.missingType).toMatch(/^application\/json/);
});

test("the window is shown, confined to app://app and has the trusted bridge", async ({ desktop: { app, page } }) => {
  const win = await app.evaluate(({ BrowserWindow }) => {
    const [w] = BrowserWindow.getAllWindows();
    return { count: BrowserWindow.getAllWindows().length, visible: w?.isVisible(), url: w?.webContents.getURL() };
  });
  expect(win).toEqual({ count: 1, visible: true, url: "app://app/" });
  expect(await page.evaluate(() => window.desktop?.platform)).toBe(process.platform);
  await expect.poll(() => page.evaluate(windowControlsInset)).toBeGreaterThan(0);
});
