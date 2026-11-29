import { describe, expect, it } from "vitest";
import { fetchLaneSpools, laneSpools, loadPrinterHost, moonrakerBase, PRINTER_HOST_KEY, savePrinterHost } from "./moonraker";

// The shape a real printer returned (Moonraker 0.11, `lane_data` namespace).
const LANE_DATA = {
  T0: { lane: "0", color: "080A0D", material: "PLA" },
  T1: { lane: "1", color: "FFFFFF", material: "PLA" },
  T2: { lane: "2", color: "D7A86A", material: "PLA", bed_temp: 60, nozzle_temp: 210 },
  T5: { lane: "5", color: "613700", material: "PLA" },
};

const respond = (status: number, body: unknown): typeof fetch =>
  (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;

describe("moonrakerBase", () => {
  it("adds http and drops trailing slashes", () => {
    expect(moonrakerBase("voron.local")).toBe("http://voron.local");
    expect(moonrakerBase(" 192.168.1.5:7125/ ")).toBe("http://192.168.1.5:7125");
    expect(moonrakerBase("https://printer/moonraker/")).toBe("https://printer/moonraker");
  });
  it("rejects empty and non-http addresses", () => {
    expect(moonrakerBase("")).toBeNull();
    expect(moonrakerBase("ftp://printer")).toBeNull();
    expect(moonrakerBase("http://")).toBeNull();
  });
});

describe("laneSpools", () => {
  it("maps tool Tn to spool n+1 with normalized colors", () => {
    expect(laneSpools(LANE_DATA)).toEqual([
      { slot: 1, color: "#080A0D" },
      { slot: 2, color: "#FFFFFF" },
      { slot: 3, color: "#D7A86A" },
      { slot: 6, color: "#613700" },
    ]);
  });
  it("falls back to the lane field and skips lanes without a usable color", () => {
    expect(laneSpools({
      lane_a: { lane: "3", color: "#ff0000" },
      T1: { lane: "1", color: "" },
      T2: { lane: "2" },
      T20: { lane: "20", color: "00FF00" },
      junk: 5,
    })).toEqual([{ slot: 4, color: "#FF0000" }]);
  });
  it("returns nothing for values that are not an object", () => {
    expect(laneSpools(null)).toEqual([]);
    expect(laneSpools([LANE_DATA.T0])).toEqual([]);
  });
});

describe("fetchLaneSpools", () => {
  it("asks Moonraker's database for lane_data", async () => {
    let url = "";
    const fetchFn = (async (u: string) => {
      url = u;
      return new Response(JSON.stringify({ result: { namespace: "lane_data", key: null, value: LANE_DATA } }));
    }) as unknown as typeof fetch;
    const result = await fetchLaneSpools("voron.local", fetchFn);
    expect(url).toBe("http://voron.local/server/database/item?namespace=lane_data");
    expect(result).toEqual({ ok: true, spools: laneSpools(LANE_DATA) });
  });
  it("reports why it failed", async () => {
    expect(await fetchLaneSpools("", respond(200, {}))).toEqual({ ok: false, reason: "address" });
    expect(await fetchLaneSpools("p", respond(404, { error: "not found" }))).toEqual({ ok: false, reason: "noLaneData" });
    expect(await fetchLaneSpools("p", respond(200, { result: { value: {} } }))).toEqual({ ok: false, reason: "noLaneData" });
    expect(await fetchLaneSpools("p", respond(401, {}))).toEqual({ ok: false, reason: "http", status: 401 });
    const offline = (async () => { throw new TypeError("Failed to fetch"); }) as typeof fetch;
    expect(await fetchLaneSpools("p", offline)).toEqual({ ok: false, reason: "unreachable" });
  });
});

describe("printer host", () => {
  it("round-trips through storage and survives a blocked one", () => {
    const map = new Map<string, string>();
    const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
    expect(loadPrinterHost(storage)).toBe("");
    savePrinterHost("voron.local", storage);
    expect(map.get(PRINTER_HOST_KEY)).toBe("voron.local");
    expect(loadPrinterHost(storage)).toBe("voron.local");
    const blocked = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } };
    expect(loadPrinterHost(blocked)).toBe("");
    expect(() => savePrinterHost("x", blocked)).not.toThrow();
  });
});
