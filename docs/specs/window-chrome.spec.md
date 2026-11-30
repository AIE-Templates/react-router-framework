# Native window policy

Electron main resolves the requested decoration before constructing each window. macOS, Windows and Linux default to `native-overlay`. `DESKTOP_CHROME_MODE=system-decorated` selects the system title bar. The reserved `custom-controls` mode and unsupported platforms fall back to system decoration. Main logs the resolved mode and any fallback reason.

Main selects `titleBarStyle`, `titleBarOverlay` and the overlay height at creation. The product requests `PRODUCT_HEADER_HEIGHT` (48). Omitting the height uses Electron’s default. macOS retains native traffic-light placement. On Windows and Linux, main updates the native overlay colors when the effective visual theme changes. The creation height also applies to these updates. A fixed-appearance window follows its own theme. See the [desktop visual specification](desktop-visual.spec.md).

The page reads native control geometry through CSS `env(titlebar-area-*)`. JavaScript can read `navigator.windowControlsOverlay.visible` and `getTitlebarAreaRect()`, and observe `geometrychange`. Use the reported viewport coordinates directly at the current zoom. Routes designate drag regions, interactive controls and safe-area ownership as described in the [layout specification](layout.spec.md).
