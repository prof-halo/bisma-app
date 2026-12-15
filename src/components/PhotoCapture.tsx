import { useEffect, useRef, useState } from "react";
import { cropToBlob, loadImage } from "../lib/images";
import { Alert, Modal } from "./ui";

/**
 * "Take photo" opens the phone camera (capture=environment); "Choose photo" opens the gallery/files.
 * After picking, a crop step lets the user pan and zoom a square frame. Output: a JPEG blob.
 */
export function PhotoButtons({ onPhoto, disabled }: { onPhoto: (b: Blob) => void; disabled?: boolean }) {
  const cam = useRef<HTMLInputElement>(null);
  const pick = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) setFile(f); };
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary" disabled={disabled} onClick={() => cam.current?.click()}>📷 Take photo</button>
        <button type="button" className="btn-secondary" disabled={disabled} onClick={() => pick.current?.click()}>Choose photo</button>
      </div>
      <input ref={cam} type="file" accept="image/*" capture="environment" className="hidden" onChange={onFile} />
      <input ref={pick} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={onFile} />
      {file ? <Cropper file={file} onCancel={() => setFile(null)} onDone={(b) => { setFile(null); onPhoto(b); }} /> : null}
    </>
  );
}

function Cropper({ file, onCancel, onDone }: { file: File; onCancel: () => void; onDone: (b: Blob) => void }) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pos, setPos] = useState({ x: 0.5, y: 0.5 }); // centre of crop, 0..1 of the free range
  const [busy, setBusy] = useState(false);
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const BOX = 300;
  useEffect(() => { loadImage(file).then(setImg).catch((e) => setErr(e.message)); }, [file]);

  if (!img) return <Modal open title="Crop photo" onClose={onCancel}>{err ? <Alert kind="error">{err}</Alert> : <div className="py-10 text-center text-sm">Loading…</div>}</Modal>;
  const base = Math.min(img.naturalWidth, img.naturalHeight);
  const side = base / zoom;                                   // crop square in source pixels
  const sx = (img.naturalWidth - side) * pos.x, sy = (img.naturalHeight - side) * pos.y;
  const scale = BOX / side;                                   // preview px per source px

  const down = (e: React.PointerEvent) => { (e.target as HTMLElement).setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, px: pos.x, py: pos.y }; };
  const move = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const freeX = (img.naturalWidth - side) * scale, freeY = (img.naturalHeight - side) * scale;
    const nx = freeX > 0 ? drag.current.px - (e.clientX - drag.current.x) / freeX : 0.5;
    const ny = freeY > 0 ? drag.current.py - (e.clientY - drag.current.y) / freeY : 0.5;
    setPos({ x: Math.min(1, Math.max(0, nx)), y: Math.min(1, Math.max(0, ny)) });
  };
  async function done() {
    setBusy(true);
    try { onDone(await cropToBlob(img!, sx, sy, side, side)); } catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  return (
    <Modal open title="Crop photo" onClose={onCancel} footer={<>
      <button className="btn-secondary" onClick={onCancel}>Cancel</button>
      <button className="btn-primary" onClick={done} disabled={busy}>{busy ? "Saving…" : "Use photo"}</button>
    </>}>
      <p className="mb-3 text-sm text-ink-soft">Drag to position the product, use the slider to zoom.</p>
      <div className="mx-auto touch-none overflow-hidden rounded-2xl bg-cream-200" style={{ width: BOX, height: BOX, position: "relative" }}
        onPointerDown={down} onPointerMove={move} onPointerUp={() => (drag.current = null)}>
        <img src={img.src} alt="" draggable={false} style={{ position: "absolute", left: -sx * scale, top: -sy * scale, width: img.naturalWidth * scale, height: img.naturalHeight * scale, maxWidth: "none" }} />
      </div>
      <input type="range" min={1} max={4} step={0.05} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="mt-4 w-full accent-blush-600" aria-label="Zoom" />
      {err ? <Alert kind="error">{err}</Alert> : null}
    </Modal>
  );
}
