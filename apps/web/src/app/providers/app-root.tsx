import type { ChromeMode, WindowChromeBridge, Shell } from "@repo/shared";
import { type ReactNode } from "react";

import { EnvironmentProvider } from "~/managers/environment/environment-provider";
import type { ManagersInitialState } from "~/managers/initial-state";
import { ManagersRegistry } from "~/managers/registry";
import { ChromeAdapterProvider } from "~/platform/chrome-adapter/chrome-adapter-provider";
import { desktopVisualSource } from "~/platform/electron/visual-source";

declare global {
  interface Window {
    desktop?: WindowChromeBridge;
  }
}

function desktopBridge() {
  return window.desktop;
}

/** Initial environment seeds hydration only; a confirmed preload identity survives route revalidation. */
export function AppRoot({
  shell,
  mode,
  fullscreen,
  chromeBridge,
  children,
  managersInitialState,
}: {
  shell?: Shell;
  mode?: ChromeMode;
  fullscreen?: boolean;
  chromeBridge?: WindowChromeBridge | null;
  children: ReactNode;
  managersInitialState?: ManagersInitialState;
}) {
  return (
    <ChromeAdapterProvider
      initial={{ shell, mode, fullscreen }}
      bridge={chromeBridge === undefined ? desktopBridge : chromeBridge}
    >
      <EnvironmentProvider>
        <ManagersRegistry
          nativeSource={desktopVisualSource}
          initialShell={shell?.kind}
          initialState={managersInitialState}
        >
          {children}
        </ManagersRegistry>
      </EnvironmentProvider>
    </ChromeAdapterProvider>
  );
}
