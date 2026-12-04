import * as cheerio from "cheerio";

export interface DigimonCard {
  sourceKey: string;
  cardNumber: string;
  variationCode: string;
  rarity: string | null;
  cardType: string | null;
  level: string | null;
  isParallel: boolean;
  cardName: string;
  colors: string[];
  playCost: number | null;
  dp: number | null;
  form: string | null;
  attribute: string | null;
  traits: string | null;
  upperText: string | null;
  lowerText: string | null;
  imageUrl: string | null;
}

const text = (value: string | undefined) => value?.replace(/\s+/g, " ").trim() || null;
const integer = (value: string | null) => value && /^\d+$/.test(value) ? Number(value) : null;

export function parseDigimonCards(html: string, pageUrl: string): DigimonCard[] {
  const $ = cheerio.load(html);
  const cards: DigimonCard[] = [];

  $(".image_lists_item").each((_, element) => {
    const item = $(element);
    const popup = item.find(".popupCol").first();
    const sourceKey = popup.attr("id")?.trim();
    const cardNumber = text(popup.find(".cardNo").first().text());
    const cardName = text(popup.find(".cardTitle").first().text());
    if (!sourceKey || !cardNumber || !cardName) return;

    const info = new Map<string, string>();
    popup.find("dl.cardInfoBox").each((__, dl) => {
      const label = text($(dl).find("dt").first().text());
      const value = text($(dl).find("dd").first().text());
      if (label && value) info.set(label, value);
    });

    const rawImage = item.find("a.card_img img:not(.parallel_icon)").first().attr("data-src")
      || item.find("a.card_img img:not(.parallel_icon)").first().attr("src");
    const imageUrl = rawImage ? new URL(rawImage.split("?")[0], pageUrl).toString() : null;
    const isParallel = sourceKey !== cardNumber || item.find(".parallel_icon").length > 0;
    const variationCode = sourceKey === cardNumber ? "N" : sourceKey.slice(cardNumber.length).replace(/^_/, "") || "P";

    cards.push({
      sourceKey,
      cardNumber,
      variationCode,
      rarity: text(popup.find(".cardRarity").first().text()),
      cardType: text(popup.find(".cardType").first().text()),
      level: text(popup.find(".cardLv").first().text()),
      isParallel,
      cardName,
      colors: (info.get("色") || "").split(/\s+/).filter(Boolean),
      playCost: integer(info.get("コスト") || null),
      dp: integer(info.get("DP") || null),
      form: info.get("形態") || null,
      attribute: info.get("属性") || null,
      traits: info.get("タイプ") || null,
      upperText: info.get("上段テキスト") || null,
      lowerText: info.get("下段テキスト") || null,
      imageUrl,
    });
  });

  return cards;
}

const FETCH_TIMEOUT_MS = 180_000;
const FETCH_ATTEMPTS = 3;

// 公式サイトは一覧ページ（1MB超）の応答が遅く、途中で接続が切れることもあるため、長めの待ち時間で数回やり直す。
async function fetchDigimonHtml(url: string) {
  let lastError: unknown;
  for (let attempt = 1; attempt <= FETCH_ATTEMPTS; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { "User-Agent": "CardFlow/0.1 (+product registration; low-frequency fetch)" },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (response.ok) return await response.text();
      lastError = new Error(`HTTP ${response.status}`);
      if (response.status < 500 && response.status !== 429) break;
    } catch (error) {
      lastError = error;
    }
    if (attempt < FETCH_ATTEMPTS) await new Promise((resolve) => setTimeout(resolve, attempt * 3_000));
  }
  const reason = lastError instanceof Error && lastError.name === "TimeoutError"
    ? `${FETCH_TIMEOUT_MS / 1000}秒以内に応答がありませんでした`
    : lastError instanceof Error ? lastError.message : String(lastError);
  throw new Error(`公式サイトの取得に失敗しました（${reason}）。時間をおいて再度お試しください。`);
}

export async function fetchDigimonCards(url: string) {
  const cards = parseDigimonCards(await fetchDigimonHtml(url), url);
  if (cards.length === 0) throw new Error("カード情報を検出できませんでした。URLまたは公式サイトの構造を確認してください。");
  return cards;
}
