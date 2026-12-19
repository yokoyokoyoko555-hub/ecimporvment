import sharp from "sharp";

export const HARRY_POTTER_IMAGE_LIMIT_BYTES = 500_000;

/** 画像の中身の形式（先頭のバイトで見る） */
export function imageFormat(input: Uint8Array) {
  if (input[0] === 0xff && input[1] === 0xd8 && input[2] === 0xff) return "jpeg";
  if (input[0] === 0x89 && input[1] === 0x50 && input[2] === 0x4e && input[3] === 0x47) return "png";
  return "other";
}

/**
 * ZIP に入れる画像。名前が .jpg なら、中身も JPEG にする。
 * 手動で足したカードは「型番.jpg」の名前だが、取得元の画像は PNG や WebP のことがあるため。
 * （.png の名前のほうは今までどおり。ハリー・ポッターの 500KB 制限などを変えないため）
 */
export async function prepareImageForExport(
  sourceType: string,
  input: Uint8Array,
  fileName = "",
) {
  const output = await prepareBySource(sourceType, input);
  if (/\.jpe?g$/i.test(fileName) && imageFormat(output) !== "jpeg")
    return sharp(output).flatten({ background: "#ffffff" }).jpeg({ quality: 92 }).toBuffer();
  return output;
}

async function prepareBySource(
  sourceType: string,
  input: Uint8Array,
) {
  // ONE PIECEの取得元にはWebP画像を配信するサイトがある一方、
  // おちゃのこCSVと画像ZIPでは.pngのファイル名を使用する。
  // 拡張子だけの変更にならないよう、画像本体も必ずPNGへ統一する。
  if (sourceType === "onepiece" || sourceType === "haikyu")
    return sharp(input)
      .png({ compressionLevel: 9, effort: 10 })
      .toBuffer();

  if (
    sourceType !== "harrypotter" ||
    input.byteLength < HARRY_POTTER_IMAGE_LIMIT_BYTES
  )
    return input;

  const metadata = await sharp(input).metadata();
  const originalWidth = metadata.width || 1000;
  const attempts = [
    { width: originalWidth, quality: 90 },
    { width: Math.min(originalWidth, 900), quality: 85 },
    { width: Math.min(originalWidth, 800), quality: 80 },
    { width: Math.min(originalWidth, 700), quality: 75 },
    { width: Math.min(originalWidth, 600), quality: 70 },
    { width: Math.min(originalWidth, 500), quality: 65 },
  ];
  for (const attempt of attempts) {
    const output = await sharp(input)
      .resize({ width: attempt.width, withoutEnlargement: true })
      .png({
        compressionLevel: 9,
        effort: 10,
        palette: true,
        quality: attempt.quality,
      })
      .toBuffer();
    if (output.byteLength < HARRY_POTTER_IMAGE_LIMIT_BYTES) return output;
  }
  throw new Error(
    "ハリー・ポッター画像を500KB未満に圧縮できませんでした",
  );
}
