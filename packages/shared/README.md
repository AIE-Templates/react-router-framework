# @repo/shared

Browser-safe shared types, constants and validation. No Node imports or runtime dependencies. Workspace consumers use the @repo/source export condition configured in Vite, Vitest and TypeScript.

`Shell` describes the host identity supplied by the entry. `WEB_SHELL` is the default for the web app. Native title-bar configuration belongs to the host.

The desktop bridge exposes platform, version, the initial visual seed, and visual mirror reads and writes.

Keep server-only implementation and Electron runtime objects out of this package.
