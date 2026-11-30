import type { OverlayAppearance, OverlayAppearanceResult, WindowChromeBridge } from "@repo/shared";

interface DocumentDeclarations {
  revision: number;
  releases: Map<string, { revision: number; failed: boolean }>;
}

function canRetryRelease(result: OverlayAppearanceResult) {
  return (
    result.status === "rejected" &&
    (result.reason === "native-update-failed" ||
      result.reason === "bridge-unavailable" ||
      result.reason === "desktop-bridge-failed")
  );
}

// Separate bundles in the same renderer realm must share the host document's sequence.
const registryKey = Symbol.for("WindowChromeBridge.declarations.v1");
function declarations(bridge: WindowChromeBridge) {
  const realm: typeof globalThis & { [registryKey]?: WeakMap<WindowChromeBridge, DocumentDeclarations> } = globalThis;
  const registry = (realm[registryKey] ??= new WeakMap());
  let document = registry.get(bridge);
  if (!document) {
    document = { revision: 0, releases: new Map() };
    registry.set(bridge, document);
  }
  return document;
}

export function connectOverlayDeclarations(bridge: WindowChromeBridge, isCurrent: () => boolean) {
  const document = declarations(bridge);
  const owners = new Set<string>();

  async function write(owner: string, appearance: OverlayAppearance | null): Promise<OverlayAppearanceResult> {
    const revision = ++document.revision;
    if (appearance === null) document.releases.set(owner, { revision, failed: false });
    else document.releases.delete(owner);
    let result: OverlayAppearanceResult;
    try {
      result = await bridge.declareOverlayAppearance({ owner, revision, appearance });
    } catch {
      result = { status: "rejected", reason: "desktop-bridge-failed" };
    }
    if (result.status === "applied" && appearance !== null) {
      // The host now has a single owner. Older releases can no longer be needed.
      for (const [released, pending] of document.releases) {
        if (pending.revision < revision) document.releases.delete(released);
      }
    } else {
      const pending = document.releases.get(owner);
      if (pending?.revision === revision) {
        if (canRetryRelease(result)) pending.failed = true;
        else document.releases.delete(owner);
      }
    }
    return result;
  }

  async function declare(owner: string, appearance: OverlayAppearance | null): Promise<OverlayAppearanceResult> {
    const changed = { status: "rejected", reason: "desktop-document-changed" } as const;
    if (!isCurrent()) return changed;
    if (appearance === null) owners.delete(owner);
    else owners.add(owner);
    let revision = document.revision + 1;
    const handoff = appearance !== null && document.releases.size > 0;
    let result = await write(owner, appearance);
    if (handoff && result.status === "rejected" && result.reason === "appearance-owner-conflict") {
      // Retry only surrendered owners, once per handoff. A newer write always takes precedence.
      const surrendered = [...document.releases.keys()];
      for (const released of surrendered) {
        if (!isCurrent() || document.revision !== revision) return isCurrent() ? result : changed;
        revision++;
        const outcome = await write(released, null);
        if (canRetryRelease(outcome)) return isCurrent() ? outcome : changed;
      }
      if (isCurrent() && document.revision === revision) result = await write(owner, appearance);
    }
    return isCurrent() ? result : changed;
  }

  function release() {
    for (const [owner, pending] of document.releases) {
      if (pending.failed) void write(owner, null);
    }
    for (const owner of owners) void write(owner, null);
    owners.clear();
  }

  return { declare, release };
}
