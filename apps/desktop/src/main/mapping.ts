import { CookieStoreLookupError } from "@electron-webhost/cookies/main";
import { PortBusyError, PortClosedError, PortFetchTimeoutError, RemoteFetchError } from "@electron-webhost/port-fetch";

import { APP_ORIGIN, isAppUrl } from "./app-url.ts";

/**
 * The origin the server sees instead. `app://` is not a special scheme for the URL parser, so its
 * origin serializes as the string "null": the API client would build `null/api/...` and React
 * Router's action check would never match. In development this is the `react-router dev` address.
 */
export const INTERNAL_ORIGIN = "http://app.desktop";

/** `app://app/path?query` → `<internalOrigin>/path?query`; `null` for any other host. */
export function toInternalUrl(appUrl: string, internalOrigin = INTERNAL_ORIGIN): string | null {
  const url = new URL(appUrl);
  if (!isAppUrl(appUrl)) return null;
  return internalOrigin + url.pathname + url.search;
}

/** Rewrites an absolute URL on the internal origin back to `app://app`; anything else is returned as is. */
export function toAppUrl(url: string, internalOrigin = INTERNAL_ORIGIN): string {
  return url.startsWith(internalOrigin + "/") || url === internalOrigin
    ? APP_ORIGIN + url.slice(internalOrigin.length)
    : url;
}

export interface RequestShape {
  method: string;
  initiatorOrigin?: string;
  internalOrigin?: string;
}

/**
 * The headers the server receives for a page's request:
 * - `Origin` and `Referer` are rewritten to the internal origin when present. Chromium does not
 *   always supply an Origin on a custom scheme. For non-GET/HEAD requests from the application
 *   or with no initiator, supply the missing Origin and Sec-Fetch-Site for the upstream CSRF check.
 * - Any `Cookie` header is dropped: Chromium sends none for `app://`, and the cookies the server gets
 *   come from the main process's jar only, which the caller adds afterwards.
 */
export function shapeRequestHeaders(
  headers: Headers,
  { method, initiatorOrigin, internalOrigin = INTERNAL_ORIGIN }: RequestShape,
): Headers {
  const out = new Headers();
  for (const [name, value] of headers) {
    if (name === "host" || name === "cookie") continue;
    out.append(name, name === "origin" || name === "referer" ? toInternal(value, internalOrigin) : value);
  }
  if (
    method !== "GET" &&
    method !== "HEAD" &&
    !out.has("origin") &&
    (initiatorOrigin === undefined || initiatorOrigin === APP_ORIGIN)
  ) {
    out.set("origin", internalOrigin);
    out.set("sec-fetch-site", "same-origin");
  }
  return out;
}

/**
 * Response headers for the page: an absolute `Location` on the internal origin goes back to
 * `app://app`, and `Set-Cookie` is removed: the main process's jar has stored it already, Chromium
 * ignores it on a protocol handler's response, and page scripts could never read it anyway.
 */
export function shapeResponseHeaders(headers: Headers, internalOrigin = INTERNAL_ORIGIN): Headers {
  const out = new Headers(headers);
  out.delete("set-cookie");
  const location = out.get("location");
  if (location) out.set("location", toAppUrl(location, internalOrigin));
  return out;
}

function toInternal(value: string, internalOrigin: string): string {
  return value.startsWith(APP_ORIGIN + "/") || value === APP_ORIGIN
    ? internalOrigin + value.slice(APP_ORIGIN.length)
    : value;
}

/**
 * The status and text an `app://` request gets when it fails in the main process. Transient failures
 * that never reached the app (the utility restarting, either side's request budget, a cookie store
 * that did not answer the lookup) are 503 so a retry makes sense; a missing response is 504; anything
 * else, the app's own failure included, is 500.
 */
export function failureStatus(err: unknown): { status: 500 | 503 | 504; message: string } {
  if (err instanceof PortClosedError) return { status: 503, message: "Server Restarting" };
  if (err instanceof PortBusyError || (err instanceof RemoteFetchError && err.code === "busy")) {
    return { status: 503, message: "Server Busy" };
  }
  if (err instanceof CookieStoreLookupError) return { status: 503, message: "Cookies Unavailable" };
  if (err instanceof PortFetchTimeoutError) return { status: 504, message: "Internal Server Error" };
  return { status: 500, message: "Internal Server Error" };
}
