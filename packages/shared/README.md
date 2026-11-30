# @repo/shared

Browser-safe shared types, constants and validation. No Node imports or runtime dependencies. Workspace consumers use the @repo/source export condition configured in Vite, Vitest and TypeScript.

`Shell` describes the host identity supplied by the entry. `WEB_SHELL` is the default for the web app. Native title-bar configuration belongs to the host.

The Electron window chrome contracts describe bootstrap, revisioned native state and bounded appearance updates.

This platform includes desktop-protocol/desktop-request contracts, header constants and preference rules. DesktopBridge extends generic chrome with host preference methods. Main/preload both validate inputs; main remains authoritative. Keep server-only implementation and Electron runtime objects out of this package. Preferences allow bounded strings, finite numbers and booleans; keys and both ASCII-header/cookie byte budgets are validated consistently. They are display settings, not credentials or authorization.
