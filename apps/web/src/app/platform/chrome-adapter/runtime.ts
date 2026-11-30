import {
  isDesktopWindowState,
  parseDesktopBootstrap,
  supportsOverlayAppearance,
  type ChromeMode,
  type WindowChromeBridge,
  type DesktopWindowState,
  type OverlayAppearance,
  type OverlayAppearanceResult,
  type Shell,
} from "@repo/shared";

export interface ChromeState {
  /** Effective native fullscreen, seeded for hydration and cleared when disconnected. */
  readonly fullscreen?: boolean;
  readonly mode: ChromeMode;
  readonly enhancement: "pending" | "available" | "unavailable";
  readonly canSetOverlayAppearance: boolean;
  readonly windowState?: Readonly<DesktopWindowState>;
  readonly diagnostic?: "invalid-bootstrap" | "host-mismatch" | "bridge-failed";
  /** Field names only: safe to expose for diagnosis, without recording host payloads. */
  readonly diagnosticFields?: readonly string[];
}

export interface ChromeAdapterSnapshot {
  readonly shell: Shell;
  readonly chrome: ChromeState;
}

export interface ChromeSeed {
  shell?: Shell;
  mode?: ChromeMode;
  fullscreen?: boolean;
}

type DeclareAppearance = (owner: string, appearance: OverlayAppearance | null) => Promise<OverlayAppearanceResult>;

// Recreated runtimes share the document bridge and must not restart its native sequence.
const appearanceRevisions = new WeakMap<WindowChromeBridge, number>();

async function sendDeclaration(
  target: WindowChromeBridge,
  owner: string,
  appearance: OverlayAppearance | null,
): Promise<OverlayAppearanceResult> {
  try {
    const revision = (appearanceRevisions.get(target) ?? 0) + 1;
    appearanceRevisions.set(target, revision);
    return await target.declareOverlayAppearance({ owner, revision, appearance });
  } catch {
    return { status: "rejected", reason: "desktop-bridge-failed" };
  }
}

/** Framework-free document runtime. No DOM reads or bridge calls during construction or SSR. */
export function createChromeAdapter(initial: ChromeSeed = {}) {
  const serverSnapshot: ChromeAdapterSnapshot = {
    shell: initial.shell ?? { kind: "web" },
    chrome: {
      fullscreen: initial.fullscreen,
      mode: initial.mode ?? "system-decorated",
      enhancement: "pending",
      canSetOverlayAppearance: false,
    },
  };
  let snapshot = serverSnapshot;
  let declare: DeclareAppearance | undefined;
  let generation = 0;
  let release: (() => void) | undefined;
  const listeners = new Set<() => void>();
  let releaseAppearances: (() => void) | undefined;
  function publish(change: Partial<Omit<ChromeState, "canSetOverlayAppearance">>, shell = snapshot.shell) {
    const chrome = { ...snapshot.chrome, ...change };
    if (chrome.diagnostic !== "host-mismatch") chrome.diagnosticFields = undefined;
    chrome.canSetOverlayAppearance =
      chrome.enhancement === "available" &&
      shell.kind === "desktop" &&
      supportsOverlayAppearance(shell.platform, chrome.mode);
    snapshot = { shell, chrome };
    for (const listener of listeners) {
      try {
        listener();
      } catch (error) {
        // Finish notifying the store and report observer errors outside the bridge call.
        queueMicrotask(() => {
          throw error;
        });
      }
    }
  }
  function disconnect(silent = false) {
    const current = ++generation;
    const clearOwners = releaseAppearances;
    const unsubscribe = release;
    declare = undefined;
    releaseAppearances = undefined;
    release = undefined;
    let diagnostic = snapshot.chrome.diagnostic;
    try {
      clearOwners?.();
      unsubscribe?.();
    } catch {
      diagnostic = "bridge-failed";
    }
    if (current === generation && !silent && snapshot.chrome.enhancement === "available") {
      publish({
        windowState: undefined,
        enhancement: "unavailable",
        fullscreen: undefined,
        diagnostic,
      });
    }
    return current;
  }
  return {
    getSnapshot: () => snapshot,
    getServerSnapshot: () => serverSnapshot,
    // A stable command for this connection; focus and other window state changes keep its identity.
    getOverlayDeclaration: () => (snapshot.chrome.canSetOverlayAppearance ? declare : undefined),
    subscribe(this: void, listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Use one stable bridge reference per document, including across adapter remounts. */
    connect(candidate: WindowChromeBridge | undefined) {
      const current = disconnect();
      const stop = () => {
        if (current === generation) disconnect();
      };
      if (current !== generation) return stop;
      if (!candidate) {
        publish({
          windowState: undefined,
          enhancement: "unavailable",
          fullscreen: undefined,
          diagnostic: undefined,
        });
        return stop;
      }
      try {
        const bootstrap = parseDesktopBootstrap(candidate.bootstrap);
        if (
          !bootstrap ||
          typeof candidate.subscribeWindowState !== "function" ||
          typeof candidate.declareOverlayAppearance !== "function"
        ) {
          if (current !== generation) return stop;
          publish({
            windowState: undefined,
            enhancement: "unavailable",
            fullscreen: undefined,
            diagnostic: "invalid-bootstrap",
          });
          return stop;
        }
        if (current !== generation) return stop;
        const owners = new Set<string>();
        releaseAppearances = () => {
          for (const owner of owners) void sendDeclaration(candidate, owner, null);
          owners.clear();
        };
        declare = async (owner, appearance) => {
          if (current !== generation) return { status: "rejected", reason: "desktop-document-changed" };
          if (appearance === null) owners.delete(owner);
          else owners.add(owner);
          const result = await sendDeclaration(candidate, owner, appearance);
          return current === generation ? result : { status: "rejected", reason: "desktop-document-changed" };
        };
        const initialShell = serverSnapshot.shell;
        const diagnosticFields: string[] =
          initialShell.kind === "desktop"
            ? (["platform", "osVersion", "desktopEnv", "sessionType"] as const).filter(
                (key) => initialShell[key] !== bootstrap.shell[key],
              )
            : [];
        if (initialShell.kind === "desktop" && serverSnapshot.chrome.mode !== bootstrap.mode)
          diagnosticFields.push("mode");
        publish(
          {
            mode: bootstrap.mode,
            windowState: undefined,
            enhancement: "available",
            diagnostic: diagnosticFields.length ? "host-mismatch" : undefined,
            diagnosticFields: diagnosticFields.length ? diagnosticFields : undefined,
          },
          bootstrap.shell,
        );
        // Publishing availability or a synchronously delivered first state may reconnect the adapter.
        if (current !== generation) return stop;
        const unsubscribe = candidate.subscribeWindowState((state) => {
          if (current !== generation || !isDesktopWindowState(state)) return;
          if (snapshot.chrome.windowState && state.revision <= snapshot.chrome.windowState.revision) return;
          publish({ windowState: { ...state }, fullscreen: state.fullscreen });
        });
        if (current === generation) release = unsubscribe;
        else unsubscribe();
      } catch {
        if (current !== generation) return stop;
        const retired = disconnect(true);
        if (retired !== generation) return stop;
        publish({
          windowState: undefined,
          enhancement: "unavailable",
          fullscreen: undefined,
          diagnostic: "bridge-failed",
        });
      }
      return stop;
    },
    async declareOverlayAppearance(
      this: void,
      owner: string,
      appearance: OverlayAppearance | null,
    ): Promise<OverlayAppearanceResult> {
      if (declare) return declare(owner, appearance);
      return { status: "unsupported", reason: "appearance-declaration-unavailable" };
    },
  };
}

export type ChromeAdapter = ReturnType<typeof createChromeAdapter>;
