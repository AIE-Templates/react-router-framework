export interface DesktopBridge {
  readonly platform: string;
  readonly version: string;
  readonly visualSeed: VisualMirrorSnapshot | null;
  readVisual(this: void): VisualMirrorSnapshot;
  pushVisual(this: void, raw: string): Promise<"ok" | "failed" | "unavailable">;
}

export interface VisualMirrorSnapshot {
  record: string | null;
  pending: boolean;
  fixedAppearance?: "light" | "dark";
}
export const DESKTOP_VISUAL_IPC = { read: "desktop:visual:read", push: "desktop:visual:push" } as const;
