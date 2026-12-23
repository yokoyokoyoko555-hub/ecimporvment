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

/** AI で作った絵の型: 絵を全面に敷き、左に飾り文字の題名、右下に発売日の札を重ねる（見本: 別の AI で作った OP-18 のバナー） */
const AI_TEXT_CENTER = 300;
const AI_TEXT_WIDTH = 520;

function drawAiTexts(ctx: Ctx, texts: BannerTexts) {
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  if (texts.game) {
    ctx.save();
    ctx.font = `700 ${fitFont(ctx, texts.game, 22, 14, AI_TEXT_WIDTH, 700)}px ${FONT}`;
    ctx.shadowColor = "rgba(0,0,0,0.8)";
    ctx.shadowBlur = 8;
    ctx.fillStyle = "#ffffff";
    ctx.fillText(texts.game, AI_TEXT_CENTER, 104);
    ctx.restore();
  }

  const title = texts.title.trim();
  // 題名の最後の行の下端（コードはその下に置く）
  let bottom = 150;
  if (title) {
    const lines = (() => {
      const size = fitFont(ctx, title, 104, 56, AI_TEXT_WIDTH);
      if (ctx.measureText(title).width <= AI_TEXT_WIDTH || !splitTitle(title)) return { lines: [title], size: ctx.measureText(title).width <= AI_TEXT_WIDTH ? size : fitFont(ctx, title, 56, 26, AI_TEXT_WIDTH) };
      const [first, second] = splitTitle(title)!;
      return { lines: [first, second], size: Math.min(fitFont(ctx, first, 70, 30, AI_TEXT_WIDTH), fitFont(ctx, second, 70, 30, AI_TEXT_WIDTH)) };
    })();
    ctx.font = `900 ${lines.size}px ${FONT}`;
    const baseY = 128 + lines.size * 0.9;
    lines.lines.forEach((line, index) => {
      const y = baseY + index * lines.size * 1.08;
      bottom = y + lines.size * 0.12;
      const red = ctx.createLinearGradient(0, y - lines.size, 0, y);
      red.addColorStop(0, "#ff5a4e");
      red.addColorStop(0.45, "#e0141b");
      red.addColorStop(1, "#6e0006");
      ctx.save();
      ctx.lineJoin = "round";
      // 外側の黒い縁と影 → 白い縁 → 赤の文字
      ctx.shadowColor = "rgba(0,0,0,0.85)";
      ctx.shadowBlur = 18;
      ctx.shadowOffsetY = 6;
      ctx.lineWidth = lines.size * 0.26;
      ctx.strokeStyle = "#0b0000";
      ctx.strokeText(line, AI_TEXT_CENTER, y);
      ctx.restore();
      ctx.lineJoin = "round";
      ctx.lineWidth = lines.size * 0.12;
      ctx.strokeStyle = "#ffffff";
      ctx.strokeText(line, AI_TEXT_CENTER, y);
      ctx.fillStyle = red;
      ctx.fillText(line, AI_TEXT_CENTER, y);
    });
  }

  if (texts.code) {
    const codeSize = fitFont(ctx, texts.code, 60, 30, AI_TEXT_WIDTH);
    const codeY = Math.min(BASE_HEIGHT - 28, bottom + 14 + codeSize * 0.88);
    const silver = ctx.createLinearGradient(0, codeY - codeSize, 0, codeY);
    silver.addColorStop(0, "#ffffff");
    silver.addColorStop(0.5, "#d6d6d6");
    silver.addColorStop(1, "#8c8c8c");
    ctx.font = `italic 900 ${codeSize}px ${FONT}`;
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.8)";
    ctx.shadowBlur = 12;
    outlinedText(ctx, texts.code, AI_TEXT_CENTER, codeY, silver, "#0b0000", 9);
    ctx.restore();
  }
  ctx.textAlign = "left";

  if (texts.badge) {
    // 右下の、斜めに切った黒い札（金の縁）
    ctx.font = `900 ${fitFont(ctx, texts.badge, 36, 18, 400)}px ${FONT}`;
    const width = ctx.measureText(texts.badge).width + 70;
    const height = 62;
    const right = BASE_WIDTH - 24;
    const top = BASE_HEIGHT - height - 22;
    const slant = 18;
    const plate = () => {
      ctx.beginPath();
      ctx.moveTo(right - width + slant, top);
      ctx.lineTo(right, top);
      ctx.lineTo(right - slant, top + height);
      ctx.lineTo(right - width, top + height);
      ctx.closePath();
    };
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.6)";
    ctx.shadowBlur = 16;
    plate();
    const dark = ctx.createLinearGradient(0, top, 0, top + height);
    dark.addColorStop(0, "#2a2a32");
    dark.addColorStop(1, "#050507");
    ctx.fillStyle = dark;
    ctx.fill();
    ctx.restore();
    const gold = ctx.createLinearGradient(right - width, 0, right, 0);
    gold.addColorStop(0, "#8a5a12");
    gold.addColorStop(0.5, "#ffe08a");
    gold.addColorStop(1, "#8a5a12");
    plate();
    ctx.lineWidth = 4;
    ctx.strokeStyle = gold;
    ctx.stroke();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(texts.badge, right - width / 2, top + height / 2 + 2);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
  }
}

function drawAiPack(ctx: Ctx, pack: HTMLImageElement | null) {
  if (!pack) return;
  // パッケージは右上に（右下は発売日の札）
  const height = 300;
  const width = Math.min(220, (pack.naturalWidth / pack.naturalHeight) * height);
  const drawHeight = (pack.naturalHeight / pack.naturalWidth) * width;
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.7)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 10;
  ctx.drawImage(pack, BASE_WIDTH - width - 36, 20, width, drawHeight);
  ctx.restore();
}

function drawAiBanner(ctx: Ctx, texts: BannerTexts, images: BannerImages) {
  if (images.art) drawCover(ctx, images.art, 0, 0, BASE_WIDTH, BASE_HEIGHT);
  else {
    ctx.fillStyle = "#1a0002";
    ctx.fillRect(0, 0, BASE_WIDTH, BASE_HEIGHT);
  }
  // 文字の側を少し暗くする（AI には左を暗めに作るよう頼んである）
  const shade = ctx.createLinearGradient(0, 0, 620, 0);
  shade.addColorStop(0, "rgba(12,0,0,0.6)");
  shade.addColorStop(1, "rgba(12,0,0,0)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, 620, BASE_HEIGHT);
  if (images.cards.some(Boolean)) drawCards(ctx, images.cards, 760, 200, 250, 215);
  drawAiPack(ctx, images.pack);
  drawLogo(ctx, images.logo);
  drawAiTexts(ctx, texts);
}

export type BannerStyle = "classic" | "ai";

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
  style: BannerStyle = "classic",
) {
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.save();
  ctx.scale(size.width / BASE_WIDTH, size.height / BASE_HEIGHT);
  if (style === "ai" && pattern !== "youtube") {
    drawAiBanner(ctx, texts, images);
  } else if (pattern === "youtube") {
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
