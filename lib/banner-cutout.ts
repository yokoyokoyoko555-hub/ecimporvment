// 白い地の画像（JPG のロゴ・パッケージ）の、ふちからつながる白い部分を透明にする。
// ふちから塗りつぶしで広げるので、絵の内側の白（文字の白など）は残す。もともと透明のある画像は触らない

/** これより明るい（RGB の一番暗い値がこれ以上の）画素を「白い地」とみなす */
export const WHITE_LEVEL = 225;
/** これ以上は完全に透明。WHITE_LEVEL との間は少しずつ透ける（ふちをなめらかに） */
const CLEAR_LEVEL = 248;

/** ふちに透明な画素があるか（あれば、もう抜いてある画像とみなす） */
export function hasTransparentEdge(data: Uint8ClampedArray, width: number, height: number) {
  for (let x = 0; x < width; x++) if (data[(x) * 4 + 3] < 250 || data[((height - 1) * width + x) * 4 + 3] < 250) return true;
  for (let y = 0; y < height; y++) if (data[(y * width) * 4 + 3] < 250 || data[(y * width + width - 1) * 4 + 3] < 250) return true;
  return false;
}

/** data（RGBA）を書きかえて、ふちからつながる白い地を透明にする。透明にした画素の数を返す */
export function removeWhiteBackground(data: Uint8ClampedArray, width: number, height: number) {
  const seen = new Uint8Array(width * height);
  const stack: number[] = [];
  const isWhite = (index: number) => Math.min(data[index * 4], data[index * 4 + 1], data[index * 4 + 2]) >= WHITE_LEVEL;
  const push = (index: number) => {
    if (seen[index] || !isWhite(index)) return;
    seen[index] = 1;
    stack.push(index);
  };
  for (let x = 0; x < width; x++) {
    push(x);
    push((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    push(y * width);
    push(y * width + width - 1);
  }
  let cleared = 0;
  while (stack.length) {
    const index = stack.pop()!;
    const level = Math.min(data[index * 4], data[index * 4 + 1], data[index * 4 + 2]);
    const alpha = level >= CLEAR_LEVEL ? 0 : Math.round(((CLEAR_LEVEL - level) / (CLEAR_LEVEL - WHITE_LEVEL)) * 255);
    data[index * 4 + 3] = Math.min(data[index * 4 + 3], alpha);
    cleared++;
    const x = index % width;
    const y = (index - x) / width;
    if (x > 0) push(index - 1);
    if (x < width - 1) push(index + 1);
    if (y > 0) push(index - width);
    if (y < height - 1) push(index + width);
  }
  return cleared;
}
