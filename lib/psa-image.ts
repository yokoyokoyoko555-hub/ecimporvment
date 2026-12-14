import sharp from "sharp";

// PSA のケースの写真から、鑑定番号・バーコード・QRコードを隠す。
// PSA の写真はケースの形に切りぬいてあるので、場所は写真の幅・高さに対する割合で決める（0〜1）。
// ずれていたら、ここの数字を直す（tests/psa-image.test.ts の見本の写真で確かめる）
export type Box = { left: number; top: number; width: number; height: number };

export const MASKS: Record<"front" | "back", Box[]> = {
  // 表のラベルのいちばん下の行: 左のバーコードと、右の鑑定番号（まん中の PSA のロゴ、上の名前とグレードは残す）
  front: [
    { left: 0.06, top: 0.148, width: 0.38, height: 0.04 },
    { left: 0.6, top: 0.148, width: 0.35, height: 0.04 },
  ],
  // 裏のラベル: 右上の QR コードと、下の行のバーコード・鑑定番号
  back: [
    { left: 0.64, top: 0.03, width: 0.25, height: 0.14 },
    { left: 0.08, top: 0.155, width: 0.85, height: 0.04 },
  ],
};

const MAX_WIDTH = 1600;

/** 隠すところを強くぼかした JPEG を返す（ぬりつぶすより、まわりの色になじむ） */
export async function maskPsaImage(input: Buffer, side: "front" | "back") {
  const { data: base, info } = await sharp(input).rotate()
    .resize({ width: MAX_WIDTH, withoutEnlargement: true })
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const overlays = await Promise.all(MASKS[side].map(async (box) => {
    const left = Math.max(0, Math.round(box.left * width));
    const top = Math.max(0, Math.round(box.top * height));
    const w = Math.max(1, Math.min(width - left, Math.round(box.width * width)));
    const h = Math.max(1, Math.min(height - top, Math.round(box.height * height)));
    // 小さく縮めてから戻すと、数字・線・QR の形が残らない
    const tiny = await sharp(base).extract({ left, top, width: w, height: h })
      .resize({ width: Math.max(2, Math.round(w / 24)), height: 2, fit: "fill" }).toBuffer();
    const smear = await sharp(tiny).resize({ width: w, height: h, fit: "fill", kernel: "linear" }).blur(Math.max(1, h / 4)).png().toBuffer();
    return { input: smear, left, top };
  }));
  return sharp(base).composite(overlays).jpeg({ quality: 88 }).toBuffer();
}
