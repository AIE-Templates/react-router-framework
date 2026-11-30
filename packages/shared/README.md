# @repo/shared

Browser-safe shared types, constants and validation. No Node imports or runtime dependencies. Workspace consumers use the @repo/source export condition configured in Vite, Vitest and TypeScript.

`AppEnvironment` is either `{ kind: "web" }` or `{ kind: "desktop", platform, osVersion }`. A desktop host appends the result of `desktopUserAgentToken({ platform, osVersion })` to its application session's UA, separated from other products by a space. The format is `<cookieSafe(APP_ID)>-desktop/1 (<platform>; <osVersion>)`, for example `framework-app-desktop/1 (win32; 10.0.26100)`. Supported platforms are `darwin`, `win32` and `linux`. Versions contain 1–64 ASCII letters, digits, dots, underscores, plus signs or hyphens and start with a letter or digit. The generator throws `TypeError` for invalid inputs.

`environmentFromUserAgent(ua: string | null | undefined): AppEnvironment` reads the first complete application token delimited by spaces, tabs or the ends of the UA string. Without a matching token it returns `WEB_ENVIRONMENT`. Anyone can send a valid token. Use the result for presentation only. Discover capabilities on the actual bridge and validate operations in the host.

The desktop bridge exposes platform, version, the initial visual seed, and visual mirror reads and writes.

Keep server-only implementation and Electron runtime objects out of this package.
