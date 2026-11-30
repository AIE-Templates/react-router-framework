interface Window {
  /** Exposed by the Electron preload in desktop windows. */
  desktop?: import("@repo/shared").DesktopBridge;
}
