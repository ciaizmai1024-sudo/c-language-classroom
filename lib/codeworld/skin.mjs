// A tiny, fixed-size raster format for private, classroom-only pets.
// Decode only 128x128, 8-bit RGB/RGBA, non-interlaced PNG. Re-encode only
// IHDR/IDAT/IEND, dropping source metadata and any ancillary chunks.
import { crc32, deflateSync, inflateSync } from "node:zlib";

export const SKIN_SIZE = 128;
export const SKIN_MAX_BYTES = 80 * 1024;
export const SKIN_MAX_BASE64 = 4 * Math.ceil(SKIN_MAX_BYTES / 3);
const SIGNATURE = Buffer.from([137,80,78,71,13,10,26,10]);
const invalid = () => { const e = new Error("皮肤图片不符合要求，请选择 PNG、JPG 或 WebP 后重新上传。"); e.status = 400; throw e; };

function chunk(name, content) {
  const type = Buffer.from(name, "ascii");
  const out = Buffer.alloc(content.length + 12);
  out.writeUInt32BE(content.length);
  type.copy(out, 4);
  content.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + content.length)), 8 + content.length);
  return out;
}

export function normalizeSkin(encoded) {
  if (typeof encoded !== "string" || encoded.length > SKIN_MAX_BASE64 ||
    !encoded.length || encoded.length % 4 !== 0 || /[^A-Za-z0-9+/=]/.test(encoded)) invalid();
  const png = Buffer.from(encoded, "base64");
  if (png.length > SKIN_MAX_BYTES || !png.subarray(0,8).equals(SIGNATURE) ||
      png.toString("base64") !== encoded) invalid();
  let offset = 8, header = null, ended = false, seenData = false, afterData = false, n = 0;
  const data = [];
  while (offset < png.length) {
    if (++n > 128 || offset + 12 > png.length) invalid();
    const length = png.readUInt32BE(offset);
    const end = offset + length + 12;
    if (end > png.length) invalid();
    const type = png.toString("latin1", offset + 4, offset + 8);
    const content = png.subarray(offset + 8, end - 4);
    if (!/^[A-Za-z]{4}$/.test(type) || crc32(png.subarray(offset + 4, end - 4)) !== png.readUInt32BE(end - 4)) invalid();
    if (offset === 8 && type !== "IHDR") invalid();
    if (type === "IHDR") {
      if (header || length !== 13 || content.readUInt32BE(0) !== SKIN_SIZE ||
        content.readUInt32BE(4) !== SKIN_SIZE || content[8] !== 8 ||
        ![2,6].includes(content[9]) || content[10] !== 0 || content[11] !== 0 || content[12] !== 0) invalid();
      header = Buffer.from(content);
    } else if (type === "IDAT") {
      if (!header || afterData) invalid();
      seenData = true;
      data.push(content);
    } else if (type === "IEND") {
      if (!header || !seenData || length !== 0 || end !== png.length) invalid();
      ended = true;
    } else {
      // No animation, palettes, critical unknown chunks or ancillary semantic
      // transparency: the browser must provide a plain RGB/RGBA raster.
      if (!header || /^[A-Z]/.test(type) || ["acTL","fcTL","fdAT","tRNS"].includes(type)) invalid();
      if (seenData) afterData = true;
    }
    offset = end;
    if (ended) break;
  }
  if (!ended) invalid();
  const rowSize = 1 + SKIN_SIZE * (header[9] === 6 ? 4 : 3);
  const expected = rowSize * SKIN_SIZE;
  let raw;
  try { raw = inflateSync(Buffer.concat(data), { maxOutputLength: expected }); } catch { invalid(); }
  if (raw.length !== expected) invalid();
  for (let i=0; i<raw.length; i+=rowSize) if (raw[i] > 4) invalid();
  const result = Buffer.concat([SIGNATURE, chunk("IHDR", header), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
  if (result.length > SKIN_MAX_BYTES) invalid();
  return result.toString("base64");
}
