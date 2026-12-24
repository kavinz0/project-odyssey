import { WIDTH } from "./columns";

/** Reads "ODY1" messages: uint32 header length, JSON header, then float64 little-endian columns. */
export function parseHistory<H extends { rows: number; width: number }>(buf: ArrayBuffer): { header: H; data: Float64Array } {
  const head = new Uint8Array(buf, 0, 4);
  if (String.fromCharCode(...head) !== "ODY1") throw new Error("The server sent an unknown history format.");
  const n = new DataView(buf).getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n))) as H;
  if (header.width !== WIDTH) throw new Error("The server records different columns from this version of the interface.");
  // The header is padded so the block starts on an 8-byte boundary and can be read in place.
  return { header, data: new Float64Array(buf, 8 + n, header.rows * WIDTH) };
}
