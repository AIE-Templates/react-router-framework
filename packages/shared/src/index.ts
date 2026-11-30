export { PRODUCT_HEADER_HEIGHT } from "./product-window.ts";
export { APP_ID, cookieSafe, storageKey, cookieName } from "./app-identity.ts";

export { serializeVisualCookie, visualCookie } from "./visual-cookie.ts";

export {
  DESKTOP_PLATFORMS,
  type DesktopPlatform,
  type AppEnvironment,
  WEB_ENVIRONMENT,
  desktopUserAgentToken,
  environmentFromUserAgent,
} from "./app-environment.ts";

export {
  VISUAL_DEFAULTS,
  createVisualRecordKernel,
  visualRecordKernel,
  type VisualPreferences,
  type VisualRecord,
} from "./visual-record.ts";
