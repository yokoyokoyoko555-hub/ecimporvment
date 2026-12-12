import test from "node:test";
import assert from "node:assert/strict";
import iconv from "iconv-lite";
import { parseCsvRows } from "../lib/legacy-csv";
import {
  buildShopifyCsv, buildTranslationCsv, convertPrice, convertToShopify, decodeCsv,
  DEFAULT_SHOPIFY_SETTINGS as DEFAULTS, missingWords, parseProductName, parseTranslationCsv,
  readOchanokoRows, SHOPIFY_HEADERS, type Edit, type ShopifySettings,
} from "../lib/shopify-csv";

const HEADER = "商品番号,商品名,カテゴリ,サブカテゴリ,型番/品番,販売価格,在庫数,公開状態,メイン写真,サブ写真1";
const run = (lines: string[], settings: Partial<ShopifySettings> = {}, words = {}, edits: Record<string, Edit> = {}) =>
  convertToShopify(readOchanokoRows([HEADER, ...lines].join("\r\n")), { ...DEFAULTS, ...settings }, words, edits);

test("シングルを英語の商品にする", () => {
  const [item] = run(["155,シャンクス 【SEC】【緑】【OP17-022】,ワンピースカード,OP-17,OP17022-01,980,3,表示,a b.jpg,OP/b.jpg"]);
  assert.equal(item.title, "Shanks OP17-022 SEC - Japanese One Piece Card Game");
  assert.equal(item.handle, "op17022-01-155");
  assert.deepEqual([item.kind, item.price, item.qty, item.include], ["single", "980", 1, true]);
  assert.deepEqual(item.images, [
    "https://torecabinks.ocnk.net/data/torecabinks/product/a%20b.jpg",
    "https://torecabinks.ocnk.net/data/torecabinks/product/OP/b.jpg",
  ]);
  assert.match(item.tags, /Green/);
  assert.deepEqual(item.warnings, []);
});

test("商品名から番号・状態・特徴・種類を読み取る", () => {
  const parsed = parseProductName("〔状態A-〕モンキー・D・ルフィ(パラレル/漫画絵)【SEC】{OP10-118}");
  assert.deepEqual(
    [parsed.base, parsed.cardNumber, parsed.condition, parsed.damaged, parsed.marks],
    ["モンキー・D・ルフィ", "OP10-118", "A-", true, ["パラレル", "漫画絵", "SEC"]],
  );
  assert.equal(parseProductName("[状態A] ナミ 【OP01-016】").damaged, false);
  assert.equal(parseProductName("ブースターパック 【OP-06】 BOX").kind, "box");
  assert.equal(parseProductName("スリーブ").kind, "other");
});

test("PSAの等級が商品名に入る", () => {
  const [item] = run(["9,【PSA10】ナミ 【SR】【OP01-016】,ワンピースカード,,X-1,30000,2,表示,a.jpg,"]);
  assert.equal(item.title, "PSA 10 Nami OP01-016 SR - Japanese One Piece Card Game");
  assert.equal(item.weight, DEFAULTS.wPsa);
});

test("在庫は国内に残す枚数を引き、上限で止める", () => {
  const line = (stock: string) => `${stock || "x"},ナミ 【OP01-016】,ワンピースカード,,N,100,${stock},表示,a.jpg,`;
  assert.deepEqual(
    run([line("1"), line("2"), line("9"), line("")], { maxQty: 3 }).map((item) => [item.qty, item.include]),
    [[0, false], [1, true], [3, true], [0, false]],
  );
});

test("準備中・価格なし・傷あり・重複は書き出さない", () => {
  const items = run([
    "1,ナミ 【OP01-016】,ワンピースカード,,A,100,5,準備中,a.jpg,",
    "2,ナミ 【OP01-016】,ワンピースカード,,B,,5,表示,a.jpg,",
    "3,【傷あり特価】[状態A-] ナミ 【OP01-016】,ワンピースカード,,Cdmg,100,5,表示,a.jpg,",
    "4,ナミ 【OP01-016】,ワンピースカード,,D,100,5,公開,a.jpg,",
    "4,ナミ 【OP01-016】,ワンピースカード,,D,100,5,公開,a.jpg,",
  ]);
  assert.deepEqual(items.map((item) => item.include), [false, false, false, true, false]);
  assert.equal(items[1].canInclude, false);
});

test("価格を換算して切り上げる", () => {
  assert.equal(convertPrice(1100, { ...DEFAULTS, exTax: true }), "1000");
  assert.equal(convertPrice(1001, DEFAULTS), "1010");
  assert.equal(convertPrice(1500, { ...DEFAULTS, currency: "EUR", rate: 150, markup: 10, rounding: 0.5 }), "11.00");
});

test("訳せない言葉を知らせ、登録した訳で直る", () => {
  const lines = ["1,謎の人 【SR】【青・黄】【OP01-099】,ワンピースカード,,A,100,5,表示,a.jpg,"];
  const before = run(lines);
  assert.deepEqual(missingWords(before), [["謎の人", 1]]);
  const words = parseTranslationCsv(buildTranslationCsv({}, ["謎の人"]).replace("謎の人,", "謎の人,Mystery"));
  const [after] = run(lines, {}, words);
  assert.equal(after.title, "Mystery OP01-099 SR - Japanese One Piece Card Game");
  assert.match(after.tags, /Blue, Yellow/);
});

test("画面で直した内容を優先する", () => {
  const [item] = run(["1,ナミ 【OP01-016】,ワンピースカード,,A,100,1,表示,a.jpg,"], {}, {}, { "a-1": { title: "My Nami", include: true, kind: "psa" } });
  assert.deepEqual([item.title, item.include, item.kind], ["My Nami", true, "psa"]);
});

test("ShopifyのCSVは列数がそろい、2枚目の写真は次の行に入る", () => {
  const items = run([
    '1,"ナミ, <b>""SP""</b> 【OP01-016】",ワンピースカード,,A,100,5,表示,a.jpg,b.jpg',
    "2,ナミ 【OP01-016】,ワンピースカード,,B,100,0,表示,a.jpg,",
  ]);
  const csv = buildShopifyCsv(items, DEFAULTS);
  const rows = parseCsvRows(csv);
  const column = (name: (typeof SHOPIFY_HEADERS)[number]) => SHOPIFY_HEADERS.indexOf(name);
  assert.ok(!csv.includes("\r") && !csv.startsWith("﻿"));
  assert.equal(rows.length, 3);
  assert.ok(rows.every((row) => row.length === SHOPIFY_HEADERS.length));
  assert.equal(rows[1][column("Status")], "draft");
  assert.deepEqual([rows[2][0], rows[2][column("Image position")]], ["", "2"]);
  assert.ok(!rows[1][column("Description")].includes("<b>"));
});

test("CP932とUTF-8を読み、違うCSVや途中で切れたCSVは断る", () => {
  assert.equal(decodeCsv(iconv.encode("商品名〜①", "cp932")), iconv.decode(iconv.encode("商品名〜①", "cp932"), "cp932"));
  assert.equal(decodeCsv(Buffer.from("﻿商品名")), "商品名");
  assert.throws(() => readOchanokoRows("a,b\n1,2"), /商品名/);
  assert.throws(() => readOchanokoRows('商品名,型番/品番\n"ナミ'), /閉じていません/);
});
