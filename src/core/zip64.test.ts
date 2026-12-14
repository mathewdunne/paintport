// unzipAll reads ZIP64 archives: some exporters write every 3MF as ZIP64, with
// sentinel values in the classic fields and the real ones in ZIP64 records.
import { describe, expect, it } from "vitest";
import { unzipAll, zipAll } from "./zip";

// Rewrites a zipAll archive the way such exporters lay it out: every central
// directory entry gets 0xFFFFFFFF sizes and offset plus a ZIP64 extra field,
// and the EOCD points through a ZIP64 locator to a ZIP64 EOCD record.
function toZip64(zip: Uint8Array): Uint8Array {
  const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const eocd = zip.length - 22;
  const count = dv.getUint16(eocd + 10, true);
  const cdStart = dv.getUint32(eocd + 16, true);
  const head = zip.subarray(0, cdStart);
  const entries: Uint8Array[] = [];
  for (let n = 0, off = cdStart; n < count; n++) {
    const nameLen = dv.getUint16(off + 28, true);
    const e = new Uint8Array(46 + nameLen + 28);
    e.set(zip.subarray(off, off + 46 + nameLen));
    const ev = new DataView(e.buffer);
    const csize = ev.getUint32(20, true), usize = ev.getUint32(24, true), lho = ev.getUint32(42, true);
    ev.setUint32(20, 0xFFFFFFFF, true);
    ev.setUint32(24, 0xFFFFFFFF, true);
    ev.setUint32(42, 0xFFFFFFFF, true);
    ev.setUint16(30, 28, true);
    const x = 46 + nameLen;
    ev.setUint16(x, 1, true);
    ev.setUint16(x + 2, 24, true);
    ev.setBigUint64(x + 4, BigInt(usize), true);
    ev.setBigUint64(x + 12, BigInt(csize), true);
    ev.setBigUint64(x + 20, BigInt(lho), true);
    entries.push(e);
    off += 46 + nameLen;
  }
  const cdSize = entries.reduce((s, e) => s + e.length, 0);
  const z64 = head.length + cdSize;
  const tail = new Uint8Array(56 + 20 + 22);
  const tv = new DataView(tail.buffer);
  tv.setUint32(0, 0x06064b50, true);
  tv.setBigUint64(4, 44n, true);
  tv.setUint16(12, 45, true);
  tv.setUint16(14, 45, true);
  tv.setBigUint64(24, BigInt(count), true);
  tv.setBigUint64(32, BigInt(count), true);
  tv.setBigUint64(40, BigInt(cdSize), true);
  tv.setBigUint64(48, BigInt(cdStart), true);
  tv.setUint32(56, 0x07064b50, true);
  tv.setBigUint64(64, BigInt(z64), true);
  tv.setUint32(72, 1, true);
  tv.setUint32(76, 0x06054b50, true);
  tv.setUint16(84, 0xFFFF, true);
  tv.setUint16(86, 0xFFFF, true);
  tv.setUint32(88, 0xFFFFFFFF, true);
  tv.setUint32(92, 0xFFFFFFFF, true);
  const out = new Uint8Array(z64 + tail.length);
  out.set(head);
  let p = head.length;
  for (const e of entries) { out.set(e, p); p += e.length; }
  out.set(tail, p);
  return out;
}

describe("unzipAll ZIP64", () => {
  it("reads an archive whose sizes and offsets are in ZIP64 records", async () => {
    const te = new TextEncoder();
    const entries = [
      { name: "3D/3dmodel.model", data: te.encode("<model>" + "x".repeat(5000) + "</model>") },
      { name: "[Content_Types].xml", data: te.encode("<Types/>") },
      { name: "_rels/.rels", data: new Uint8Array([1, 2, 3]) },
    ];
    const plain = await zipAll(entries);
    const z64 = toZip64(plain);
    expect(await unzipAll(z64)).toEqual(await unzipAll(plain));
  });
});
