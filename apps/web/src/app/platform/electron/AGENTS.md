# Electron web adapters

Keep Electron visual-state synchronization here. Main appends the application product to the session UA. Web components read the shared AppEnvironment from useAppEnvironment(). Detect native capabilities on the bridge and validate privileged operations in the host. These adapters may consume Core managers and shared browser-safe contracts; Core must not import host protocol implementations. Root, host code and route modules may compose these adapters.

Use ~/platform/electron for application-root imports and ./ for colocated modules. Do not import src/host from application code. Keep true host-dependent tests under src/host with an explicit Node or jsdom environment; retain pure module/component tests beside their sources. Mock paths follow the same alias rules.

AppRoot injects desktopVisualSource into VisualManager. Keep its serialized reader self-contained and use the cached visualSeed record and its fixedAppearance there. On connection, readVisual returns the current mirror and its pending flag. pushVisual returns the durability result. Renderer reconciliation owns cookie and localStorage writes and multi-window synchronization.
