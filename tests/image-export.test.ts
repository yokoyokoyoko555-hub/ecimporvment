import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {
  HARRY_POTTER_IMAGE_LIMIT_BYTES,
  imageFormat,
  prepareImageForExport,
} from "../lib/image-export";

test("500KB未満のハリー・ポッター画像は加工しない", async () => {
  const input = new Uint8Array([1, 2, 3]);
  const output = await prepareImageForExport("harrypotter", input);
  assert.equal(output, input);
});

test("ハリー・ポッター画像をPNGのまま500KB未満にする", async () => {
  const width = 900;
  const height = 1260;
  const pixels = Buffer.allocUnsafe(width * height * 3);
  for (let index = 0; index < pixels.length; index += 1)
    pixels[index] = (index * 31 + Math.floor(index / 97)) % 256;
  const input = await sharp(pixels, { raw: { width, height, channels: 3 } })
    .png({ compressionLevel: 0 })
    .toBuffer();
  assert.ok(input.byteLength >= HARRY_POTTER_IMAGE_LIMIT_BYTES);

  const output = await prepareImageForExport("harrypotter", input);
  const metadata = await sharp(output).metadata();
  assert.equal(metadata.format, "png");
  assert.ok(output.byteLength < HARRY_POTTER_IMAGE_LIMIT_BYTES);
});

test("他タイトルの画像は500KB以上でも加工しない", async () => {
  const input = new Uint8Array(HARRY_POTTER_IMAGE_LIMIT_BYTES + 1);
  const output = await prepareImageForExport("digimon", input);
  assert.equal(output, input);
});

test("ワンピースのWebP画像を実データもPNGへ変換する", async () => {
  const input = await sharp({
    create: {
      width: 32,
      height: 48,
      channels: 4,
      background: { r: 220, g: 20, b: 60, alpha: 1 },
    },
  })
    .webp()
    .toBuffer();
  assert.equal((await sharp(input).metadata()).format, "webp");

  const output = await prepareImageForExport("onepiece", input);
  const metadata = await sharp(output).metadata();
  assert.equal(metadata.format, "png");
  assert.deepEqual(Array.from(output.slice(0, 8)), [
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  ]);
});

test("ハイキューのWebP画像を実データもPNGへ変換する", async () => {
  const input = await sharp({
    create: {
      width: 32,
      height: 48,
      channels: 4,
      background: { r: 245, g: 120, b: 20, alpha: 1 },
    },
  })
    .webp()
    .toBuffer();
  const output = await prepareImageForExport("haikyu", input);
  assert.equal((await sharp(output).metadata()).format, "png");
});

test("名前が .jpg の画像は、PNG で取れても中身を JPEG にする（手動で足したカード）", async () => {
  const png = await sharp({ create: { width: 4, height: 4, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 0.5 } } }).png().toBuffer();
  const output = await prepareImageForExport("manual:onepiece", png, "OP01-001-01.jpg");
  assert.equal(imageFormat(output), "jpeg");
  // 名前を渡さないとき・もう JPEG のときは、今までどおり
  assert.equal(await prepareImageForExport("manual:onepiece", png), png);
  const jpeg = await sharp(png).jpeg().toBuffer();
  assert.equal(await prepareImageForExport("manual:onepiece", jpeg, "a.JPG"), jpeg);
});
