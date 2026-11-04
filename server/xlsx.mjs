// 极简 xlsx 读取：只做成绩导入需要的部分。
// xlsx 本体是 zip：解中央目录 → 取 sheet XML 与 sharedStrings → 还原文本单元格。
import { inflateRawSync } from "node:zlib";

function zipEntries(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0 && i > buf.length - 66000; i--)
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  if (eocd < 0) throw Error("不是有效的 xlsx 文件（缺少目录记录）。");
  const total = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const files = {};
  for (let n = 0; n < total; n++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) break;
    const method = buf.readUInt16LE(off + 10);
    const size = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const local = buf.readUInt32LE(off + 42);
    const name = buf.toString("utf8", off + 46, off + 46 + nameLen);
    const localNameLen = buf.readUInt16LE(local + 26);
    const localExtraLen = buf.readUInt16LE(local + 28);
    const start = local + 30 + localNameLen + localExtraLen;
    const raw = buf.subarray(start, start + size);
    files[name] = method === 8 ? inflateRawSync(raw) : raw;
    off += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

const unesc = (s) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, "&");

const colIndex = (letters) => {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

function sharedStrings(xml) {
  const out = [];
  for (const si of xml.match(/<si\b[^>]*?(?:\/>|>[\s\S]*?<\/si>)/g) || []) {
    out.push(
      [...si.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)]
        .map((m) => unesc(m[1]))
        .join(""),
    );
  }
  return out;
}

function sheetRows(xml, ss) {
  const rows = [];
  for (const row of xml.match(/<row\b[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g) || []) {
    const cells = [];
    for (const m of row.matchAll(/<c([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = m[1] || "";
      const inner = m[2] || "";
      const ref = attrs.match(/r="([A-Z]+)\d+"/);
      if (!ref) continue;
      const type = (attrs.match(/t="(\w+)"/) || [])[1] || "";
      let value = "";
      const inline = inner.match(/<is>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>[\s\S]*?<\/is>/);
      const v = inner.match(/<v[^>]*>([\s\S]*?)<\/v>/);
      if (inline) value = unesc(inline[1]);
      else if (v) {
        value = unesc(v[1]);
        if (type === "s") value = ss[Number(value)] ?? "";
      }
      cells[colIndex(ref[1])] = value;
    }
    rows.push(cells);
  }
  return rows;
}

export function parseWorkbook(buf) {
  const files = zipEntries(Buffer.from(buf));
  const ss = files["xl/sharedStrings.xml"]
    ? sharedStrings(files["xl/sharedStrings.xml"].toString("utf8"))
    : [];
  const text = (n) => (files[n] ? files[n].toString("utf8") : "");
  // 按 workbook.xml + rels 还原真正的工作表顺序与名称。
  const rels = {};
  for (const tag of text("xl/_rels/workbook.xml.rels").match(
    /<Relationship\b[^>]*>/g,
  ) || []) {
    const id = (tag.match(/Id="([^"]+)"/u) || [])[1];
    let target = (tag.match(/Target="([^"]+)"/u) || [])[1];
    if (!id || !target) continue;
    if (!target.startsWith("xl/")) target = "xl/" + target.replace(/^\/+/, "");
    rels[id] = target;
  }
  const sheets = [];
  for (const tag of text("xl/workbook.xml").match(/<sheet\b[^>]*>/g) || []) {
    const name = (tag.match(/name="([^"]*)"/) || [])[1] || "";
    const rid = (tag.match(/r:id="([^"]*)"/) || [])[1] || "";
    const file = rels[rid];
    if (file && files[file])
      sheets.push({ name, rows: sheetRows(files[file].toString("utf8"), ss) });
  }
  if (!sheets.length)
    for (const n of Object.keys(files)
      .filter((n) => /^xl\/worksheets\/[\w-]+\.xml$/.test(n))
      .sort())
      sheets.push({ name: n, rows: sheetRows(files[n].toString("utf8"), ss) });
  return sheets;
}
