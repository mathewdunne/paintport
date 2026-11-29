// "Sync from Klipper": reads the loaded filaments from Moonraker's `lane_data` database
// namespace (the one OrcaSlicer reads; filled by AFC, Happy Hare and similar), one entry per
// tool: `{ "T0": { lane: "0", color: "080A0D", material: "PLA" }, ... }`. Tool Tn is spool n+1.
// The only request is the one the user starts, to the printer address they typed.
import { normalizeHex, type MixSlot } from "@/core";
import { MAX_SPOOLS } from "@/doc/mapping";
import { browserStorage, type KeyValueStorage } from "@/persist/exportSettings";

export const PRINTER_HOST_KEY = "paintportplus.printerHost";

/** The address typed last, or "". */
export function loadPrinterHost(storage: KeyValueStorage | null = browserStorage()): string {
  try {
    return storage?.getItem(PRINTER_HOST_KEY) ?? "";
  } catch {
    return "";
  }
}

export function savePrinterHost(host: string, storage: KeyValueStorage | null = browserStorage()): void {
  try {
    storage?.setItem(PRINTER_HOST_KEY, host);
  } catch {
    // The address then lasts only for this page view.
  }
}

/** "voron.local", "192.168.1.5:7125/" or "https://printer" -> the base URL without a trailing slash; null when it is not a usable address. */
export function moonrakerBase(host: string): string | null {
  const text = host.trim();
  if (!text) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.origin + url.pathname.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

const HEX = /^#?[0-9a-f]{6}$/i;

/**
 * The spools in a `lane_data` value, by slot. The tool number comes from the key (`T<n>`), else
 * from `lane`; entries without a color (an empty lane) or beyond 16 spools are left out.
 */
export function laneSpools(value: unknown): MixSlot[] {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return [];
  const bySlot = new Map<number, string>();
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry !== "object" || entry === null) continue;
    const e = entry as Record<string, unknown>;
    const tool = /^T(\d+)$/i.exec(key)?.[1] ?? (typeof e.lane === "string" || typeof e.lane === "number" ? String(e.lane) : "");
    if (!/^\d+$/.test(tool)) continue;
    const slot = Number(tool) + 1;
    if (slot > MAX_SPOOLS || typeof e.color !== "string" || !HEX.test(e.color.trim())) continue;
    bySlot.set(slot, normalizeHex(e.color.trim()));
  }
  return [...bySlot].map(([slot, color]) => ({ slot, color })).sort((a, b) => a.slot - b.slot);
}

export type SyncResult =
  | { ok: true; spools: MixSlot[] }
  | { ok: false; reason: "address" | "unreachable" | "noLaneData" | "http"; status?: number };

/** Fetches the printer's lanes. Never throws. */
export async function fetchLaneSpools(host: string, fetchFn: typeof fetch = globalThis.fetch.bind(globalThis)): Promise<SyncResult> {
  const base = moonrakerBase(host);
  if (!base) return { ok: false, reason: "address" };
  let response: Response;
  try {
    // targetAddressSpace: Chrome's Local Network Access lets an https page reach a printer on
    // the local network over http with it (after the user allows it). Other browsers ignore it.
    response = await fetchFn(`${base}/server/database/item?namespace=lane_data`, {
      signal: AbortSignal.timeout(8000),
      targetAddressSpace: "local",
    } as RequestInit);
  } catch {
    return { ok: false, reason: "unreachable" };
  }
  // Moonraker answers 404 for a namespace that does not exist.
  if (response.status === 404) return { ok: false, reason: "noLaneData" };
  if (!response.ok) return { ok: false, reason: "http", status: response.status };
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { ok: false, reason: "noLaneData" };
  }
  const value = (body as { result?: { value?: unknown } } | null)?.result?.value;
  const spools = laneSpools(value);
  return spools.length > 0 ? { ok: true, spools } : { ok: false, reason: "noLaneData" };
}
