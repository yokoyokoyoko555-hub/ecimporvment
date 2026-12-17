import { randomBytes } from "node:crypto";
import sharp from "sharp";
import { query } from "./db";

// 未開封品などの写真を JPEG にして保存し、Shopify が取りにこられる公開の URL を返す
export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
export const MAX_UPLOAD_FILES = 10;
const MAX_SIDE = 2000;

export class ProductImageError extends Error {}

/** 写真を JPEG（長い辺 2000px まで、向きを直す）にする。写真でなければ ProductImageError */
export async function toJpeg(input: Buffer) {
  try {
    return await sharp(input).rotate().resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" }).jpeg({ quality: 88 }).toBuffer();
  } catch {
    throw new ProductImageError("写真として読めないファイルです（JPEG・PNG・WebP などの写真を選んでください）");
  }
}

export const imageUrl = (origin: string, id: string) => `${origin}/api/product-images/${id}.jpg`;

/** 保存して id を返す。公式サイトの写真は元の URL で一度だけ保存する */
export async function saveProductImage(data: Buffer, source: "official" | "upload", sourceUrl: string | null = null) {
  const jpeg = await toJpeg(data);
  const id = randomBytes(16).toString("hex");
  const result = await query<{ id: string }>(
    `INSERT INTO product_images (id, source, source_url, data) VALUES ($1,$2,$3,$4)
     ON CONFLICT (source_url) WHERE source_url IS NOT NULL DO UPDATE SET source_url=EXCLUDED.source_url
     RETURNING id`,
    [id, source, sourceUrl, jpeg],
  );
  return result.rows[0].id;
}

/** 公式サイトの写真を取り込む（前に取り込んでいれば同じ URL） */
export async function importOfficialImage(url: string) {
  const saved = await query<{ id: string }>("SELECT id FROM product_images WHERE source_url=$1", [url]);
  if (saved.rows[0]) return saved.rows[0].id;
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new ProductImageError(`公式サイトの写真を取れませんでした（${response.status}）`);
  return saveProductImage(Buffer.from(await response.arrayBuffer()), "official", url);
}
