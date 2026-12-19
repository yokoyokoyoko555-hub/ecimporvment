import test from "node:test";
import assert from "node:assert/strict";
import { readOchanokoRows } from "../lib/shopify-csv";
import { convertForAdmin, validApiToken } from "../lib/shopify-convert-api";

const HEADER = "商品番号,商品名,カテゴリ,サブカテゴリ,型番/品番,販売価格,在庫数,公開状態,メイン写真";
const rows = (...lines: string[]) => readOchanokoRows([HEADER, ...lines].join("\r\n"));

test("admin から: 新しい商品を Shopify の形にする（在庫0でも作る。数は入れない。公開）", () => {
  const [result] = convertForAdmin(rows("155,シャンクス 【SEC】【緑】【OP17-022】,ワンピースカード,OP-17,OP17022-01,980,0,表示,a.jpg"), {}, {});
  assert.equal(result.create, true);
  if (!result.create) return;
  assert.equal(result.code, "OP17022-01");
  assert.equal(result.product.title, "Shanks OP17-022 SEC - Japanese One Piece Card Game");
  assert.equal(result.product.status, "ACTIVE");
  assert.deepEqual(result.product.variants[0].inventoryQuantities, []);
  assert.equal(result.product.variants[0].sku, "OP17022-01");
  assert.equal(result.product.variants[0].inventoryItem.harmonizedSystemCode, "9504.40");
  assert.deepEqual(result.product.files.map((file) => file.originalSource), ["https://torecabinks.ocnk.net/data/torecabinks/product/a.jpg"]);
});

test("admin から: 出さないカテゴリ・非公開・確認が必要な商品は作らない", () => {
  const results = convertForAdmin(rows(
    "1,スリーブ,サプライ,,SLV-1,500,3,表示,s.jpg",
    "2,シャンクス 【SEC】【OP17-022】,ワンピースカード,OP-17,OP17022-02,980,3,非表示,a.jpg",
    "3,なぞのカード,ワンピースカード,OP-17,X-1,980,3,表示,a.jpg",
  ), {}, {});
  assert.deepEqual(results.map((result) => result.create), [false, false, false]);
  assert.match(results[0].create ? "" : results[0].reason, /サプライ/);
  assert.match(results[1].create ? "" : results[1].reason, /非表示/);
  assert.match(results[2].create ? "" : results[2].reason, /確認が必要/);
});

test("合言葉: 32文字以上で、合うときだけ通す", () => {
  const token = "x".repeat(40);
  assert.equal(validApiToken(`Bearer ${token}`, token), true);
  assert.equal(validApiToken(`Bearer ${token}y`, token), false);
  assert.equal(validApiToken(null, token), false);
  assert.equal(validApiToken("Bearer short", "short"), false);
});

test("admin から: 0円・価格が空の商品も 0円で作る（在庫は admin が価格を入れてから送る）。マイナスは作らない", () => {
  const results = convertForAdmin(rows(
    "11,ルフィ 【L】【赤】【ST37-001】,ワンピースカード,ST-37,ST37001-01,0,0,表示,a.jpg",
    "12,ルフィ 【L】【赤】【ST37-001】,ワンピースカード,ST-37,ST37001-02,,0,表示,a.jpg",
    "13,ルフィ 【L】【赤】【ST37-001】,ワンピースカード,ST-37,ST37001-03,-5,0,表示,a.jpg",
  ), {}, {});
  assert.deepEqual(results.map((result) => result.create), [true, true, false]);
  assert.equal(results[0].create && results[0].product.variants[0].price, "0");
});
