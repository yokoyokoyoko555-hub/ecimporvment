import * as cheerio from "cheerio";
import type { AnyNode } from "domhandler";
import type { DigimonCard } from "@/lib/digimon";

const clean = (value: string | undefined) => value?.replace(/\s+/g, " ").trim() || null;
const integer = (value: string | null) => value && /^\d+$/.test(value) ? Number(value) : null;

function displayedRarity(rawRarity: string | null, variationCode: string, variants: number) {
  const officialRarity = (rawRarity || "").replace(/\s+/g, "");
  if (officialRarity === "SPカード" || officialRarity === "SP") return "SP";
  if (variationCode === "N") return rawRarity;
  if (rawRarity === "L") return "リーダーパラレル";
  const number = Number(variationCode.replace(/^P/i, "")) || 1;
  if (number >= 2 && variants >= 2) return "スーパーパラレル";
  return "パラレル";
}

export function parseOnePieceCards(html: string, pageUrl: string): DigimonCard[] {
  const $ = cheerio.load(html);
  const variantCounts = new Map<string, number>();
  $("dl.modalCol").each((_, element) => {
    const sourceKey = $(element).attr("id") || "";
    const cardNumber = clean($(element).find(".infoCol span").first().text());
    if (cardNumber && sourceKey.startsWith(`${cardNumber}_p`)) variantCounts.set(cardNumber, (variantCounts.get(cardNumber) || 0) + 1);
  });
  const cards: DigimonCard[] = [];
  $("dl.modalCol").each((_, element) => {
    const modal = $(element);
    const sourceKey = modal.attr("id")?.trim();
    const info = modal.find(".infoCol span").map((__, span) => clean($(span).text())).get();
    const cardNumber = info[0];
    const rawRarity = info[1];
    const cardType = info[2];
    const cardName = clean(modal.find(".cardName").first().text());
    if (!sourceKey || !cardNumber || !cardName) return;
    const suffix = sourceKey.slice(cardNumber.length).replace(/^_/, "");
    const variationCode = suffix ? suffix.toUpperCase() : "N";
    const rawImage = modal.find(".frontCol img").first().attr("data-src") || modal.find(".frontCol img").first().attr("src");
    const imageUrl = rawImage ? new URL(rawImage.split("?")[0], pageUrl).toString() : null;
    const color = clean(modal.find(".color").first().clone().children("h3").remove().end().text());
    const attribute = modal.find(".attribute img").first().attr("alt") || null;
    const traits = clean(modal.find(".feature").first().clone().children("h3").remove().end().text());
    const effect = clean(modal.find(".text").first().clone().children("h3").remove().end().text());
    const cost = clean(modal.find(".cost").first().clone().children("h3").remove().end().text());
    const power = clean(modal.find(".power").first().clone().children("h3").remove().end().text());
    cards.push({
      sourceKey, cardNumber, variationCode, rarity: displayedRarity(rawRarity, variationCode, variantCounts.get(cardNumber) || 0),
      cardType, level: null, isParallel: variationCode !== "N", cardName,
      colors: (color || "").split(/[\/・]/).map((value) => value.trim()).filter(Boolean),
      playCost: integer(cost), dp: integer(power), form: null, attribute, traits,
      upperText: null, lowerText: effect, imageUrl,
    });
  });
  return cards;
}

function tableValue(
  $: cheerio.CheerioAPI,
  table: cheerio.Cheerio<AnyNode>,
  label: string,
) {
  let value: string | null = null;
  table.find("tr").each((_, row) => {
    const cells = $(row).find("td");
    cells.each((index, cell) => {
      if (clean($(cell).find("strong").first().text()) === label) {
        value = clean(cells.eq(index + 1).text());
      }
    });
  });
  return value;
}

function fullWidthAmpersand(value: string | null) {
  return value?.replace(/&/g, "＆") || value;
}

/**
 * ティアワンメディアの記事型カードリストを解析する。
 * 記事中の概要表ではなく、カード詳細ブロックだけを対象にする。
 */
export function parseTierOneOnePieceCards(
  html: string,
  pageUrl: string,
): DigimonCard[] {
  const $ = cheerio.load(html);
  const cards: DigimonCard[] = [];

  $("p.wp-block-paragraph").each((_, element) => {
    const metadata = clean($(element).text());
    const match = metadata?.match(
      /^([A-Z][A-Z0-9]*-\d+)\s*\|\s*([^|]+)\s*\|\s*([^|]+)$/i,
    );
    if (!match) return;

    const metadataNode = $(element);
    const nameNode = metadataNode.nextAll("p.wp-block-paragraph").first();
    const detail = nameNode.nextAll("div.wp-block-columns").first();
    const cardName = fullWidthAmpersand(clean(nameNode.text()));
    const image = detail.find("figure.wp-block-image img").first();
    const rawImage = image.attr("data-src") || image.attr("src");
    const table = detail.find("table").first();
    if (!cardName || !rawImage || !table.length) return;

    // ティアワンは番号の書き間違いがある（ST-37 の 006・007 のパラレルで、番号だけが入れ替わっていた。名前と画像は合っている）。
    // 画像のファイル名（st37-007p.webp）の番号が同じ弾で違っていたら、画像のほうを正しいとする
    const listed = match[1].toUpperCase();
    const fromImage = /\/([a-z]+\d*)-(\d{3})p?\d*\.[a-z]+$/i.exec(rawImage.split("?")[0]);
    const cardNumber = fromImage && `${fromImage[1]}-`.toUpperCase() === listed.replace(/\d+$/, "")
      ? `${fromImage[1].toUpperCase()}-${fromImage[2]}` : listed;
    const rarity = clean(match[2]);
    const cardType = clean(match[3]);
    const color = tableValue($, table, "色");
    const cost = tableValue($, table, "コスト");
    const power = tableValue($, table, "パワー");
    const attribute = tableValue($, table, "属性");
    let traits: string | null = null;
    let effect: string | null = null;
    table.find("td[colspan]").each((__, cell) => {
      const label = clean($(cell).find("strong").first().text());
      const clone = $(cell).clone();
      clone.find("strong").first().remove();
      const value = clean(clone.text());
      if (label === "特徴") traits = value;
      if (label === "テキスト") effect = value;
    });

    cards.push({
      sourceKey: `tierone-${cardNumber.toLowerCase()}-${cards.length + 1}`,
      cardNumber,
      variationCode: "N",
      rarity,
      cardType,
      level: null,
      isParallel: false,
      cardName,
      colors: (color || "")
        .split(/[\/・]/)
        .map((value) => value.trim())
        .filter(Boolean),
      playCost: integer(cost),
      dp: integer(power),
      form: null,
      attribute,
      traits,
      upperText: null,
      lowerText: effect,
      imageUrl: new URL(rawImage.split("?")[0], pageUrl).toString(),
    });
  });

  // パラレルは「L (パラレル)」のようにレアリティの横に書いてあるだけなので、通常版と分ける（P1, P2…）。
  // 分けないと通常版と同じ商品になって入らない（2026-12-18 ST-37 で確認）
  const parallel = /\s*[（(][^）)]*パラレル[^）)]*[）)]\s*/;
  const seen = new Map<string, number>();
  const marked = cards.map((card) => {
    if (!card.rarity || !parallel.test(card.rarity)) return card;
    const number = (seen.get(card.cardNumber) || 0) + 1;
    seen.set(card.cardNumber, number);
    return { ...card, variationCode: `P${number}`, isParallel: true, rarity: card.rarity.replace(parallel, "").trim() || null };
  });
  return marked.map((card) =>
    card.isParallel ? { ...card, rarity: displayedRarity(card.rarity, card.variationCode, seen.get(card.cardNumber) || 0) ?? card.rarity } : card);
}

export async function fetchOnePieceCards(url: string) {
  const response = await fetch(url, { headers: { "User-Agent": "CardFlow/0.1 (+product registration; low-frequency fetch)" }, signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`ONE PIECEカード情報の取得に失敗しました（HTTP ${response.status}）`);
  const html = await response.text();
  const hostname = new URL(url).hostname.replace(/^www\./, "");
  const cards = hostname === "tier-one-onepiece.jp"
    ? parseTierOneOnePieceCards(html, url)
    : parseOnePieceCards(html, url);
  if (!cards.length) throw new Error("カード情報を検出できませんでした。対応済みのカードリストURLか確認してください。");
  return cards;
}
