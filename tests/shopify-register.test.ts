import { test } from "node:test";
import assert from "node:assert/strict";
import { convertToShopify, DEFAULT_SHOPIFY_SETTINGS, readOchanokoRows } from "../lib/shopify-csv";
import { shopifyRegisterItemSchema } from "../lib/shopify-register";

test("海外EC の画面で変換したシングルは、そのまま Shopify に登録する形として通る", () => {
  const csv = [
    "商品番号,商品名,カテゴリ,サブカテゴリ,型番/品番,販売価格,在庫数,公開状態,メイン写真,サブ写真1",
    "1,モンキー・D・ルフィ 【L】【赤青】【ST37-001】,スタートデッキ,砂漠の王女と海賊たち ST-37,ST37001-01,300,2,表示,https://example.com/a.jpg,",
  ].join("\r\n");
  const [item] = convertToShopify(readOchanokoRows(csv), DEFAULT_SHOPIFY_SETTINGS);
  const { code, handle, title, description, kind, tags, images, price, weight, qty, language } = item;
  const parsed = shopifyRegisterItemSchema.safeParse({ code, handle, title, description, kind, tags, images, price, weight, qty, language });
  assert.ok(parsed.success, JSON.stringify(parsed.error?.issues));
  assert.equal(parsed.data?.code, "ST37001-01");
});
