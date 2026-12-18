import { cardLayout, type BannerPattern, type BannerTexts } from "./banner";

// 入荷バナーを canvas に描く（ブラウザで動く）。座標は 1080×420 で考え、大きさに合わせて拡大する

const FONT = '"Noto Sans JP","Hiragino Kaku Gothic ProN","Yu Gothic","YuGothic","Meiryo",sans-serif';
const BASE_WIDTH = 1080;
const BASE_HEIGHT = 420;
const TEXT_LEFT = 44;
const TEXT_WIDTH = 500;

type Ctx = CanvasRenderingContext2D;

function roundedRect(ctx: Ctx, x: number, y: number, width: number, height: number, radius: number) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + width, y, x + width, y + height, radius);
  ctx.arcTo(x + width, y + height, x, y + height, radius);
  ctx.arcTo(x, y + height, x, y, radius);
  ctx.arcTo(x, y, x + width, y, radius);
  ctx.closePath();
}

function drawCover(ctx: Ctx, image: HTMLImageElement, x: number, y: number, width: number, height: number) {
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const drawWidth = image.naturalWidth * scale;
  const drawHeight = image.naturalHeight * scale;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, width, height);
  ctx.clip();
  ctx.drawImage(image, x + (width - drawWidth) / 2, y + (height - drawHeight) / 2, drawWidth, drawHeight);
  ctx.restore();
}

function drawBackground(ctx: Ctx, art: HTMLImageElement | null, glowX = 790) {
  if (art) {
    // 自分で入れた絵（キービジュアル）を敷いて、文字の側を暗くする
    drawCover(ctx, art, 0, 0, BASE_WIDTH, BASE_HEIGHT);
    const shade = ctx.createLinearGradient(0, 0, 640, 0);
    shade.addColorStop(0, "rgba(40,0,0,0.75)");
    shade.addColorStop(1, "rgba(40,0,0,0)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, 640, BASE_HEIGHT);
    drawGoldLines(ctx);
    return;
  }
  const base = ctx.createLinearGradient(0, 0, BASE_WIDTH, BASE_HEIGHT);
  base.addColorStop(0, "#2b0405");
  base.addColorStop(0.55, "#7a0f12");
  base.addColorStop(1, "#320506");
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, BASE_WIDTH, BASE_HEIGHT);

  // カードの後ろの光の筋
  ctx.save();
  ctx.translate(glowX, 215);
  for (let index = 0; index < 18; index += 1) {
    ctx.rotate((Math.PI * 2) / 18);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(700, -38);
    ctx.lineTo(700, 38);
    ctx.closePath();
    ctx.fillStyle = index % 2 ? "rgba(255,226,160,0.06)" : "rgba(255,255,255,0.025)";
    ctx.fill();
  }
  ctx.restore();

  const glow = ctx.createRadialGradient(glowX, 215, 20, glowX, 215, 360);
  glow.addColorStop(0, "rgba(255,214,140,0.45)");
  glow.addColorStop(1, "rgba(255,214,140,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, BASE_WIDTH, BASE_HEIGHT);

  // 文字の側を暗くして読みやすくする
  const shade = ctx.createLinearGradient(0, 0, 600, 0);
  shade.addColorStop(0, "rgba(0,0,0,0.55)");
  shade.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, 600, BASE_HEIGHT);

  drawGoldLines(ctx);
}

function drawGoldLines(ctx: Ctx) {
  // 上下の金の線
  const gold = ctx.createLinearGradient(0, 0, BASE_WIDTH, 0);
  gold.addColorStop(0, "#8a5a12");
  gold.addColorStop(0.5, "#ffe08a");
  gold.addColorStop(1, "#8a5a12");
  ctx.fillStyle = gold;
  ctx.fillRect(0, 0, BASE_WIDTH, 5);
  ctx.fillRect(0, BASE_HEIGHT - 5, BASE_WIDTH, 5);
}

function drawCards(ctx: Ctx, images: (HTMLImageElement | null)[], centerX = 790, span = 470, maxHeight = 330, centerY = 218) {
  const slots = cardLayout(images.length, centerX, span, maxHeight, centerY)
    .map((slot) => ({ ...slot, image: images[slot.index] }))
    .sort((a, b) => a.z - b.z);
  for (const slot of slots) {
    if (!slot.image) continue;
    ctx.save();
    ctx.translate(slot.x, slot.y);
    ctx.rotate((slot.angle * Math.PI) / 180);
    const left = -slot.width / 2;
    const top = -slot.height / 2;
    const radius = slot.height * 0.035;
    ctx.shadowColor = "rgba(0,0,0,0.65)";
    ctx.shadowBlur = 26;
    ctx.shadowOffsetY = 12;
    roundedRect(ctx, left, top, slot.width, slot.height, radius);
    ctx.fillStyle = "#111";
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.clip();
    // 写真の縦横がカードと違っても、はみ出した分を切って埋める
    const image = slot.image;
    const scale = Math.max(slot.width / image.naturalWidth, slot.height / image.naturalHeight);
    const drawWidth = image.naturalWidth * scale;
    const drawHeight = image.naturalHeight * scale;
    ctx.drawImage(image, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
    ctx.restore();
  }
}

function drawLogo(ctx: Ctx, logo: HTMLImageElement | null) {
  if (!logo) return;
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.45)";
  ctx.shadowBlur = 12;
  roundedRect(ctx, 26, 22, 104, 104, 14);
  ctx.fillStyle = "#fff";
  ctx.fill();
  ctx.restore();
  ctx.drawImage(logo, 32, 28, 92, 92);
}

function fitFont(ctx: Ctx, text: string, max: number, min: number, width: number, weight = 900) {
  for (let size = max; size >= min; size -= 2) {
    ctx.font = `${weight} ${size}px ${FONT}`;
    if (ctx.measureText(text).width <= width) return size;
  }
  return min;
}

/** 長い名前は2行に分ける（空白・中黒・「と」の近くで切る） */
export function splitTitle(title: string): [string, string] | null {
  const middle = title.length / 2;
  const breaks = [...title.matchAll(/[\s・／/]|と(?=[^と]*$)/g)].map((match) => (match.index ?? 0) + (/\s/.test(match[0]) ? 0 : 1));
  if (!breaks.length) return [title.slice(0, Math.ceil(middle)), title.slice(Math.ceil(middle))];
  const at = breaks.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0];
  const first = title.slice(0, at).trim();
  const second = title.slice(at).trim();
  return first && second ? [first, second] : null;
}

function outlinedText(ctx: Ctx, text: string, x: number, y: number, fill: string | CanvasGradient, stroke = "#1c0000", line = 8) {
  ctx.lineJoin = "round";
  ctx.lineWidth = line;
  ctx.strokeStyle = stroke;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

function drawTexts(ctx: Ctx, texts: BannerTexts) {
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";

  if (texts.game) {
    ctx.font = `800 19px ${FONT}`;
    ctx.fillStyle = "#f6d998";
    ctx.fillText(texts.game.split("").join(" "), TEXT_LEFT, 170);
  }

  const title = texts.title.trim();
  const white = ctx.createLinearGradient(0, 180, 0, 290);
  white.addColorStop(0, "#ffffff");
  white.addColorStop(1, "#ffe6b0");
  // 1行で 40px 以上にできれば1行、できなければ2行に分ける
  const oneLine = fitFont(ctx, title, 64, 40, TEXT_WIDTH);
  const fitsOneLine = ctx.measureText(title).width <= TEXT_WIDTH;
  if (fitsOneLine || !splitTitle(title)) {
    ctx.font = `900 ${fitsOneLine ? oneLine : fitFont(ctx, title, 40, 22, TEXT_WIDTH)}px ${FONT}`;
    outlinedText(ctx, title, TEXT_LEFT, 246, white);
  } else {
    const [first, second] = splitTitle(title)!;
    const size = Math.min(fitFont(ctx, first, 48, 26, TEXT_WIDTH), fitFont(ctx, second, 48, 26, TEXT_WIDTH));
    ctx.font = `900 ${size}px ${FONT}`;
    outlinedText(ctx, first, TEXT_LEFT, 222, white, "#1c0000", 7);
    outlinedText(ctx, second, TEXT_LEFT, 222 + size * 1.15, white, "#1c0000", 7);
  }

  if (texts.code) {
    const gold = ctx.createLinearGradient(0, 270, 0, 316);
    gold.addColorStop(0, "#fff3c4");
    gold.addColorStop(1, "#e0a32c");
    ctx.font = `italic 900 44px ${FONT}`;
    outlinedText(ctx, texts.code, TEXT_LEFT, 318, gold, "#1c0000", 7);
  }

  if (texts.badge) {
    ctx.font = `900 30px ${FONT}`;
    const size = fitFont(ctx, texts.badge, 30, 18, 420);
    const width = ctx.measureText(texts.badge).width + 56;
    const top = 340;
    const height = 54;
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.5)";
    ctx.shadowBlur = 14;
    const fill = ctx.createLinearGradient(0, top, 0, top + height);
    fill.addColorStop(0, "#ffe9a6");
    fill.addColorStop(0.5, "#f5c24a");
    fill.addColorStop(1, "#c98a12");
    roundedRect(ctx, TEXT_LEFT, top, width, height, height / 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.restore();
    ctx.font = `900 ${size}px ${FONT}`;
    ctx.fillStyle = "#5a0a0c";
    ctx.textBaseline = "middle";
    ctx.fillText(texts.badge, TEXT_LEFT + 28, top + height / 2 + 1);
    ctx.textBaseline = "alphabetic";
  }
}

function drawPack(ctx: Ctx, pack: HTMLImageElement | null) {
  if (!pack) return;
  // パッケージの画像を右下に、縦 360 に合わせて置く
  const height = 360;
  const width = Math.min(260, (pack.naturalWidth / pack.naturalHeight) * height);
  const drawHeight = (pack.naturalHeight / pack.naturalWidth) * width;
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.6)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 10;
  ctx.drawImage(pack, BASE_WIDTH - width - 30, BASE_HEIGHT - drawHeight - 26, width, drawHeight);
  ctx.restore();
}

/** YouTube の告知: 左に絵とカード・大きい文字、右に白地の「再生」の案内 */
function drawYoutube(ctx: Ctx, texts: BannerTexts, cards: (HTMLImageElement | null)[], logo: HTMLImageElement | null, art: HTMLImageElement | null) {
  const panelX = 760;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, panelX, BASE_HEIGHT);
  ctx.clip();
  drawBackground(ctx, art, 470);
  drawCards(ctx, cards, 470, 430, 300, 225);
  ctx.restore();
  drawLogo(ctx, logo);

  ctx.textAlign = "left";
  const yellow = ctx.createLinearGradient(0, 30, 0, 110);
  yellow.addColorStop(0, "#ffffff");
  yellow.addColorStop(1, "#d9d9d9");
  if (texts.game) {
    ctx.font = `900 ${fitFont(ctx, texts.game, 74, 30, panelX - 170)}px ${FONT}`;
    outlinedText(ctx, texts.game, 150, 100, yellow, "#111", 12);
  }
  if (texts.code) {
    ctx.font = `900 ${fitFont(ctx, texts.code, 88, 36, panelX - 60)}px ${FONT}`;
    outlinedText(ctx, texts.code, 24, 262, "#ffffff", "#111", 14);
  }
  if (texts.title) {
    const gold = ctx.createLinearGradient(0, 330, 0, 410);
    gold.addColorStop(0, "#fff3a0");
    gold.addColorStop(0.5, "#f5c400");
    gold.addColorStop(1, "#c07a00");
    ctx.font = `900 ${fitFont(ctx, texts.title, 84, 34, panelX - 60)}px ${FONT}`;
    const width = ctx.measureText(texts.title).width;
    outlinedText(ctx, texts.title, Math.max(24, (panelX - width) / 2), 398, gold, "#111", 14);
  }

  // 右の白地
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(panelX, 0, BASE_WIDTH - panelX, BASE_HEIGHT);
  const centerX = panelX + (BASE_WIDTH - panelX) / 2;
  // 再生ボタン
  roundedRect(ctx, centerX - 66, 70, 132, 92, 24);
  ctx.fillStyle = "#ff0000";
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(centerX - 18, 96);
  ctx.lineTo(centerX + 26, 116);
  ctx.lineTo(centerX - 18, 136);
  ctx.closePath();
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.textAlign = "center";
  ctx.fillStyle = "#111";
  ctx.font = `900 44px ${FONT}`;
  ctx.fillText("YouTube", centerX, 222);
  ctx.font = `120px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif`;
  ctx.fillText("\u{1F446}", centerX + 8, 350);
  if (texts.badge) {
    ctx.font = `900 ${fitFont(ctx, texts.badge, 32, 18, BASE_WIDTH - panelX - 30)}px ${FONT}`;
    ctx.fillText(texts.badge, centerX, 398);
  }
  ctx.textAlign = "left";
}

export type BannerImages = {
  cards: (HTMLImageElement | null)[];
  logo: HTMLImageElement | null;
  art: HTMLImageElement | null;
  pack: HTMLImageElement | null;
};

export function drawBanner(
  canvas: HTMLCanvasElement,
  size: { width: number; height: number },
  pattern: BannerPattern,
  texts: BannerTexts,
  images: BannerImages,
) {
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.save();
  ctx.scale(size.width / BASE_WIDTH, size.height / BASE_HEIGHT);
  if (pattern === "youtube") {
    drawYoutube(ctx, texts, images.cards, images.logo, images.art);
  } else {
    drawBackground(ctx, images.art);
    // パッケージがあるときは、カードを少し左に寄せる
    if (images.pack) drawCards(ctx, images.cards, 640, 230, 290, 222);
    else drawCards(ctx, images.cards);
    drawPack(ctx, images.pack);
    drawLogo(ctx, images.logo);
    drawTexts(ctx, texts);
  }
  ctx.restore();
}
