import type { AckCoalesceOptions } from "@electron-webhost/port-fetch";

/**
 * Main and utility use the same ACK threshold, below the default 1 MiB window on each end.
 * Compare batching with immediate ACKs using DESKTOP_PORT_ACK_COALESCE=0 in the desktop
 * benchmark (scripts/bench.ts). For transport benchmarks, see
 * https://github.com/electron-webhost/transport#development-and-verification.
 */
export const PORT_ACK_COALESCE: AckCoalesceOptions = { bytes: 256 * 1024, delayMs: 1 };
