import { useState } from "react";
import type { CwSave } from "./api";

const MAX_FILE = 3 * 1024 * 1024;
const SIZE = 128;
const SUPPORTED = new Set(["image/png", "image/jpeg", "image/webp"]);

// Crop-free, transparent padding; only a small raster leaves the browser.
async function prepareSkin(file: File): Promise<string> {
  if (!SUPPORTED.has(file.type) || file.size > MAX_FILE || file.size === 0)
    throw new Error("请选择 3 MB 以内的 PNG、JPG 或 WebP 图片。");
  const bitmap = await createImageBitmap(file);
  try {
    if (!bitmap.width || !bitmap.height || bitmap.width > 4096 || bitmap.height > 4096)
      throw new Error("图片最长边不能超过 4096 像素。");
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("浏览器不能处理图片。");
    const scale = Math.min(SIZE / bitmap.width, SIZE / bitmap.height);
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    ctx.drawImage(bitmap, Math.round((SIZE - w) / 2), Math.round((SIZE - h) / 2), w, h);
    const url = canvas.toDataURL("image/png");
    if (!url.startsWith("data:image/png;base64,")) throw new Error("无法生成预览图片。");
    return url.slice("data:image/png;base64,".length);
  } finally { bitmap.close(); }
}

export function SkinEditor({ save, skin, busy, onChange }: {
  save: CwSave; skin: string | null; busy: boolean;
  onChange: (png: string | null) => Promise<boolean>;
}) {
  const [preview, setPreview] = useState<string | null>(null);
  const [converting, setConverting] = useState(false);
  const [error, setError] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const meta = save.skin;
  if (!meta) return null; // compatible with an older server while staging
  const active = busy || converting;
  const shown = preview ?? skin;
  return <section className="cw-skin" aria-label="自定义皮肤">
    <h4>🎨 自定义宠物皮肤</h4>
    <p>等级 {meta.unlockLevel} 解锁 · 当前 Lv.{save.level}
      {meta.unlocked ? " · 已解锁，免费更换" : ` · 还需 ${Math.max(0,meta.unlockLevel-save.level)} 级`}</p>
    <p className="muted">这是私有外观，不改变宠物能力、进化和奖励。只用自己的作品或获授权的图片，不上传真人照片、姓名、二维码等个人信息。</p>
    {meta.unlocked && <>
      {shown && <img className="cw-skin-preview" width={96} height={96} alt={preview ? "待保存皮肤预览" : "已保存的私有皮肤"} src={"data:image/png;base64,"+shown} />}
      <label className="cw-skin-input">选择皮肤图片（PNG/JPG/WebP，最多 3 MB）
        <input type="file" accept="image/png,image/jpeg,image/webp" disabled={active} aria-label="选择皮肤图片"
          onChange={async e => {
            const file = e.target.files?.[0]; e.target.value = "";
            if (!file) return;
            setError(""); setConverting(true); setPreview(null);
            try { setPreview(await prepareSkin(file)); }
            catch (err) { setError(err instanceof Error ? err.message : "图片读取失败。"); }
            finally { setConverting(false); }
          }} />
      </label>
      {converting && <p role="status">正在生成本地预览…</p>}
      {preview && <div className="cw-actions">
        <button className="cw-btn cw-btn-primary" type="button" disabled={active} onClick={async () => {
          if (await onChange(preview)) setPreview(null);
        }}>确认保存皮肤</button>
        <button className="cw-btn" type="button" disabled={active} onClick={() => setPreview(null)}>取消预览</button>
      </div>}
    </>}
    {meta.updated !== null && <div className="cw-actions">
      {confirmRemove ? <>
        <span>恢复原版外观？不影响任何养成进度。</span>
        <button type="button" className="cw-btn" disabled={active} onClick={async () => { if (await onChange(null)) { setConfirmRemove(false); setPreview(null); } }}>确认恢复</button>
        <button type="button" className="cw-btn" disabled={active} onClick={() => setConfirmRemove(false)}>取消</button>
      </> : <button type="button" className="cw-btn" disabled={active} onClick={() => setConfirmRemove(true)}>恢复原版皮肤</button>}
    </div>}
    {error && <p role="alert" className="cw-warn">{error}</p>}
    <small>选择后先预览，再确认保存。自动缩放至 128×128，原文件不上传；仅自己的宠物页和编程预览显示。</small>
  </section>;
}
