import { createHash, timingSafeEqual } from "node:crypto";
import { toProductSetInput } from "./shopify-api";
import { convertToShopify, DEFAULT_SHOPIFY_SETTINGS, type Edit, type OchanokoRow } from "./shopify-csv";

// admin-torecabinks が、おちゃのこの CSV を取り込んだときに、新しい商品を Shopify の形にしてもらうための窓口（/api/shopify/convert）。
// 変換の決まりは「海外EC（Shopify）」の画面と同じ。admin が Shopify に作り、在庫と価格は admin が送る

// 最初は出さないと決めたカテゴリ（2026-12-13）。自動では作らない
export const AUTO_EXCLUDED_CATEGORIES = ["サプライ", "デッキ販売", "オリパ", "NARUTO"];

// 自動で作るときの設定: 在庫0でも、価格が0円・空でも作る（admin が価格を入れたら、価格と在庫を送って連携を始める）、公開して売る
export const AUTO_SETTINGS = { ...DEFAULT_SHOPIFY_SETTINGS, skipZero: false, zeroPrice: true, status: "active" };

/** 合言葉（CARDFLOW_API_TOKEN）が合うか。長さで時間が変わらないように、ハッシュにしてから比べる */
export function validApiToken(header: string | null, token = process.env.CARDFLOW_API_TOKEN?.trim() || "") {
  if (token.length < 32) return false;
  const given = header?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() ?? "";
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(given), digest(token));
}

export type ConvertResult =
  | { code: string; create: true; product: ReturnType<typeof toProductSetInput>; warnings: string[] }
  | { code: string; create: false; reason: string };

/**
 * おちゃのこの行を Shopify の商品（productSet の形。在庫の数は入れない）にする。
 * 自動で作らないもの（出さないカテゴリ・おちゃのこで非公開・確認が必要な商品）は、理由を付けて返す
 */
export function convertForAdmin(rows: OchanokoRow[], words: Record<string, string>, edits: Record<string, Edit>): ConvertResult[] {
  return convertToShopify(rows, AUTO_SETTINGS, words, edits).map((item, index) => {
    const code = item.code || rows[index]["型番/品番"] || "";
    const category = (rows[index]["カテゴリ"] || "").trim();
    if (AUTO_EXCLUDED_CATEGORIES.some((name) => category.includes(name))) return { code, create: false, reason: `「${category}」は海外に出さない` };
    if (!item.include || !item.canInclude) return { code, create: false, reason: item.skip || "出さない設定" };
    // 写真なし・価格なし（0円）は作ってよい。価格は admin が入れたときに送る
    const warnings = item.warnings.filter((warning) => warning !== "写真なし" && warning !== "価格なし");
    if (warnings.length) return { code, create: false, reason: `確認が必要（${warnings.join("、")}）。CardFlow の「海外EC（Shopify）」で確かめてください` };
    const product = toProductSetInput(item, AUTO_SETTINGS, "0");
    product.variants[0].inventoryQuantities = [];
    return { code, create: true, product, warnings: item.warnings };
  });
}
