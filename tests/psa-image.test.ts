import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { MASKS, maskPsaImage } from "../lib/psa-image";

// 白地に黒い縞（バーコードのつもり）の写真で、隠すところだけが変わり、縞が消えることを確かめる
test("鑑定番号・バーコードのところだけをぼかす", async () => {
  const width = 400, height = 600;
  const stripes = Buffer.alloc(width * height * 3, 255);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x += 4) stripes.fill(0, (y * width + x) * 3, (y * width + x + 2) * 3);
  const input = await sharp(stripes, { raw: { width, height, channels: 3 } }).png().toBuffer();
  const output = await sharp(await maskPsaImage(input, "front")).raw().toBuffer({ resolveWithObject: true });
  assert.deepEqual([output.info.width, output.info.height], [width, height]);
  const pixel = (x: number, y: number) => output.data[(y * width + x) * 3];
  const box = MASKS.front[0];
  const cy = Math.round((box.top + box.height / 2) * height);
  const row = Array.from({ length: 40 }, (_, i) => pixel(Math.round(box.left * width) + 20 + i, cy));
  assert.ok(Math.max(...row) - Math.min(...row) < 40, "隠したところに縞が残っている");
  const outside = Array.from({ length: 8 }, (_, i) => pixel(200 + i, 450));
  assert.ok(Math.max(...outside) - Math.min(...outside) > 150, "隠さないところまで変わっている");
});
