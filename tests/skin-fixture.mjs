// Tiny synthetic image fixture, no students' images or third-party art.
import { crc32, deflateSync } from "node:zlib";
import { randomBytes } from "node:crypto";
const sig = Buffer.from([137,80,78,71,13,10,26,10]);
export function pngChunk(name,data) {
  const t=Buffer.from(name);
  const out=Buffer.alloc(data.length+12);
  out.writeUInt32BE(data.length);
  t.copy(out,4); data.copy(out,8);
  out.writeUInt32BE(crc32(out.subarray(4,-4)),out.length-4);
  return out;
}
export function makeSkin({size=128, color=6, pixel=120, metadata=false, animated=false, badFilter=false, rawLength=null, noise=false}={}) {
  const h=Buffer.alloc(13);h.writeUInt32BE(size,0);h.writeUInt32BE(size,4);h[8]=8;h[9]=color;
  const row=1+128*(color===6?4:3);
  const raw=noise ? randomBytes(rawLength ?? 128*row) : Buffer.alloc(rawLength ?? 128*row,pixel);
  for(let i=0;i<raw.length;i+=row) raw[i]=badFilter?5:0;
  return Buffer.concat([sig,pngChunk("IHDR",h),...(metadata?[pngChunk("tEXt",Buffer.from("note\0synthetic"))]:[]),
    ...(animated?[pngChunk("acTL",Buffer.alloc(8))]:[]),pngChunk("IDAT",deflateSync(raw)),pngChunk("IEND",Buffer.alloc(0))]).toString("base64");
}
