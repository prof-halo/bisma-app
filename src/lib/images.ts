import { supabase } from "./supabase";

export const BUCKET = "product-images";
export const imageUrl = (path: string | null | undefined, width?: number) => {
  if (!path) return null;
  const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
  return width ? data.publicUrl : data.publicUrl;
};

/** Loads a File into an HTMLImageElement (respects EXIF orientation in modern browsers). */
export function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error("That file is not a picture we can read."));
    img.src = url;
  });
}

/** Crops (sx, sy, size in source pixels; square) and scales to at most `max` px, returning a JPEG blob.
 *  Only cropping/scaling: colours and the product itself are never altered. */
export async function cropToBlob(img: HTMLImageElement, sx: number, sy: number, sw: number, sh: number, max = 1400): Promise<Blob> {
  const scale = Math.min(1, max / Math.max(sw, sh));
  const c = document.createElement("canvas");
  c.width = Math.round(sw * scale); c.height = Math.round(sh * scale);
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Could not process the photo."))), "image/jpeg", 0.88));
}

export async function uploadProductImage(productId: string, blob: Blob, variantId: string | null, makePrimary: boolean) {
  const path = `${productId}/${crypto.randomUUID()}.jpg`;
  const up = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: "image/jpeg", cacheControl: "31536000", upsert: false });
  if (up.error) throw up.error;
  if (makePrimary) await supabase.from("product_images").update({ is_primary: false }).eq("product_id", productId).eq("is_primary", true);
  const { error } = await supabase.from("product_images").insert({ product_id: productId, variant_id: variantId, storage_path: path, is_primary: makePrimary });
  if (error) { await supabase.storage.from(BUCKET).remove([path]); throw error; }
  return path;
}

export async function removeProductImage(id: string, path: string) {
  const { error } = await supabase.from("product_images").delete().eq("id", id);
  if (error) throw error;
  await supabase.storage.from(BUCKET).remove([path]);
}
