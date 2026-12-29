import test from "node:test";
import assert from "node:assert/strict";
import {
  codeAfter, englishPlaymatName, englishSupplyName, mainImages, nextFileCode, parseDesigns, singleRow, sleeveRows, supplyType,
} from "../lib/official-others";
import { uniqueProducts, type OfficialProduct } from "../lib/onepiece-products";
import { customsFor, DEFAULT_SHOPIFY_SETTINGS } from "../lib/shopify-csv";
import { specialProductSchema, toShopifyItem, type ExistingBoxRow, type SpecialProduct } from "../lib/special-products";

const row = (product_code: string, product_name: string): ExistingBoxRow => ({ product_code, product_name, sale_price: 280, is_damaged: false });
const official = (title: string, url = "https://www.onepiece-cardgame.com/products/a.html"): OfficialProduct =>
  ({ category: "others", code: "", title, name: title, url, thumbnail: null, releaseDate: null, msrp: null });
const PAGE = "https://www.onepiece-cardgame.com/products/other/sleeve.php";
const listPage = (names: string[], count = names.length) =>
  `<h4>商品名</h4><div class="x"><ul>${names.map((name) => `<li>・${name}</li>`).join("")}</ul></div><h4>内容</h4><div>全${count}種：スリーブ70枚入り</div>`;

test("公式の「その他」: スリーブ・プレイマット・カードコレクションだけ。ケース・ストレージ・バインダー・セットは出さない", () => {
  const type = (title: string) => supplyType(official(title));
  assert.deepEqual(["オフィシャルカードスリーブ 9", "オフィシャルプレイマット&カードセット-ルフィ&ボニー-", "プレミアムカードコレクション-ウタ-"].map(type), ["sleeve", "playmat", "file"]);
  assert.deepEqual(["オフィシャルスリーブ＆カードケース-ウタ-", "オフィシャルストレージボックス 2", "9ポケットバインダー2022 Ver.1", "オフィシャルダイス&ダイスケース", "ONE PIECE カードゲーム 1st ANNIVERSARY SET", "チャンピオンシップセット2022 ナミ"].map(type), [null, null, null, null, null, null]);
  assert.equal(supplyType({ category: "boosters", title: "スリーブ" }), null);
});

const TITLES = ["オフィシャルカードスリーブ 1", "オフィシャルカードスリーブ 10", "オフィシャルカードスリーブ 7", "オフィシャルカードスリーブ リミテッドエディション", "オフィシャルカードスリーブ リミテッドエディションvol.2"];

test("スリーブ: 店の商品を公式の商品ごとに分ける（1 と 10、vol. なしと vol.2 を混ぜない。50枚売りは使わない）", () => {
  const rows = [
    row("SV10-1", "【10枚】オフィシャルカードスリーブ1 モンキー・Ｄ・ルフィ 【スリーブ】【1】"), row("SV50-1", "【50枚】オフィシャルカードスリーブ1 モンキー・Ｄ・ルフィ 【スリーブ】【1】"),
    row("SV10-38", "【10枚】オフィシャルカードスリーブ10 シャンクス【スリーブ】【38】"),
    row("SV10-55", "【10枚】オフィシャルカードスリーブ リミテッドエディション しらほし【スリーブ】【55】"), row("SV10-59", "【10枚】オフィシャルカードスリーブ リミテッドエディションvol.2 サンジ【スリーブ】【59】"),
  ];
  const codes = (title: string) => sleeveRows(title, TITLES, { designs: [], count: null }, rows).map((item) => item.existing?.product_code);
  assert.deepEqual(TITLES.map(codes), [["SV10-1"], ["SV10-38"], [undefined], ["SV10-55"], ["SV10-59"]]);
});

test("スリーブ: 店にない絵柄だけ新しい商品にする。名前の書き方だけ違うものは新しくしない", () => {
  const names = ["うるティ", "３兄弟", "シルバーズ･レイリー"].map((name) => `オフィシャルカードスリーブ 7 ${name}`);
  const found = parseDesigns(listPage(names), "オフィシャルカードスリーブ 7", PAGE);
  assert.equal(found.count, 3);
  const shop = [row("SV10-25", "【10枚】オフィシャルカードスリーブ7 うるティ【スリーブ】【25】"), row("SV10-27", "【10枚】オフィシャルカードスリーブ7 三兄弟(幼少期)【スリーブ】【27】")];
  const rows = sleeveRows("オフィシャルカードスリーブ 7", TITLES, found, shop);
  assert.deepEqual(rows.map((item) => [item.existing?.product_code ?? null, item.name]), [
    ["SV10-25", "オフィシャルカードスリーブ7 うるティ"], ["SV10-27", "オフィシャルカードスリーブ7 三兄弟(幼少期)"], [null, "オフィシャルカードスリーブ 7 シルバーズ･レイリー"],
  ]);
  // 数がそろっていれば、名前が合わなくても店の商品だけ
  const full = sleeveRows("オフィシャルカードスリーブ 7", TITLES, found, [...shop, row("SV10-26", "【10枚】オフィシャルカードスリーブ7 冥王【スリーブ】【26】")]);
  assert.equal(full.every((item) => item.existing), true);
});

test("スリーブ: 新しいページは写真の名前から絵柄と写真を読む。全種類が写った写真は絵柄の写真にしない", () => {
  const html = ["オフィシャルカードスリーブ 7", "オフィシャルカードスリーブ 7 ロキ"].map((alt, at) => `<img src="/images/img_item0${at + 1}.webp" alt="『${alt}』の商品画像">`).join("");
  assert.deepEqual(parseDesigns(html, "オフィシャルカードスリーブ 7", PAGE).designs, [{ name: "オフィシャルカードスリーブ 7 ロキ", image: "https://www.onepiece-cardgame.com/images/img_item02.webp" }]);
});

test("プレイマット・ファイル: 決め手の言葉が全部入った 1 件だけつなぐ。決まらなければ店の商品を候補にする", () => {
  const shop = [
    row("PM-16", "オフィシャルプレイマット(五老星) 【プレイマット】【BASE SHOPリミテッドプレイマットvol.2】【未使用】"), row("PM-20", "オフィシャルプレイマット(ナミ&ロビン)【プレイマット】【未使用】"),
    row("PM-11", "オフィシャルプレイマット(麦わらの一味)【プレイマット】【リミテッドエディションvol.1】【未開封】"), row("PM-13", "オフィシャルプレイマット(麦わらの一味) 【プレイマット】【リミテッドエディション vol.5】【未使用】"),
    row("FILE07", "プレミアムカードコレクション-Live Action Edition-"), row("FILE18", "プレミアムカードコレクション-BASE SHOP リミテッドカードコレクションvol.2-"),
  ];
  const code = (type: "playmat" | "file", title: string) => singleRow(type, title, shop).existing?.product_code;
  assert.equal(code("playmat", "ONE PIECEカードゲーム BASE SHOPリミテッドプレイマットvol.2 -五老星-"), "PM-16");
  assert.equal(code("playmat", "オフィシャルプレイマット -ナミ&ロビン-"), "PM-20");
  assert.equal(code("playmat", "オフィシャルプレイマット リミテッドエディション vol.5"), "PM-13");
  assert.equal(code("file", "ONE PIECEカードゲーム BASE SHOPリミテッドカードコレクション vol.2"), "FILE18");
  assert.equal(code("file", "プレミアムカードコレクション-Live Action Edition-"), "FILE07");
  assert.equal(code("file", "プレミアムカードコレクション-Live Action Edition vol.2 麦わらの一味-"), undefined);
  assert.equal(singleRow("playmat", "オフィシャルプレイマット エース＆サボ", shop).candidates.length, 4);
});

test("新しい商品コード: FILE は店の一番大きい番号の次。何個も入れるときは続きの番号", () => {
  assert.equal(nextFileCode(["FILE00", "FILE19", "FILE07"]), "FILE20");
  assert.deepEqual([codeAfter("SV10-133", 2), codeAfter("PM-09", 1), codeAfter("FILE20", 0)], ["SV10-135", "PM-10", "FILE20"]);
});

test("英語の商品名: 公式のカードの英語名と言葉で作る。日本語が残れば空", () => {
  assert.equal(englishSupplyName("sleeve", "【10枚】オフィシャルカードスリーブ9 シュガー【スリーブ】【35】"), "Official Card Sleeves 9 Sugar (10 Sleeves)");
  assert.equal(englishSupplyName("sleeve", "オフィシャルカードスリーブ 公認店エディションVol.3 カードスリーブ ニコ・ロビン"), "Official Card Sleeves Authorized Store Edition Vol.3 Nico Robin (10 Sleeves)");
  assert.equal(englishSupplyName("file", "プレミアムカードコレクション - ベストセレクション vol.7 -"), "Premium Card Collection - Best Selection Vol.7");
  assert.equal(englishSupplyName("sleeve", "オフィシャルカードスリーブ 20 謎の新人"), "");
  assert.equal(englishPlaymatName("オフィシャルプレイマット リミテッドエディション vol.5", "オフィシャルプレイマット(麦わらの一味) 【プレイマット】"), "Official Playmat Limited Edition Vol.5 (Straw Hat Crew)");
});

test("写真: 古い商品ページは上の大きな写真、新しいページは商品の写真", () => {
  assert.deepEqual(mainImages('<img src="../../images/products/other/file/mv_01.jpg?v2" alt="">', PAGE, ["thumb"], "thumb"), ["https://www.onepiece-cardgame.com/images/products/other/file/mv_01.jpg?v2"]);
  assert.deepEqual(mainImages("", PAGE, ["a", "thumb"], "thumb"), ["a"]);
});

test("一覧: ページの境目で 2 回出た商品は 1 つにする。同じページの別の名前の商品は残す", () => {
  assert.equal(uniqueProducts([official("A"), official("A"), official("B")]).length, 2);
});

test("Shopify: スリーブは「未開封」と書かず、プレイマットの HS コードは 4016.10", () => {
  const product = (box_type: "sleeve" | "playmat", hs_code: string) => ({
    ...specialProductSchema.parse({
      kind: "box", code: box_type === "sleeve" ? "SV10-35" : "PM-17", game: "ワンピースカード", language: "ja", name: "x", name_en: "Official Playmat", box_type,
      price: 3000, overseas_price: null, cost: null, quantity: 1, weight: null, images: [], hs_code,
    }), id: "1", smaregi_exported_at: null, ochanoko_exported_at: null, shopify_exported_at: null, updated_at: "",
  }) as SpecialProduct;
  const mat = toShopifyItem(product("playmat", "4016.10"), DEFAULT_SHOPIFY_SETTINGS, {});
  assert.equal(customsFor(mat, DEFAULT_SHOPIFY_SETTINGS).hsCode, "4016.10");
  assert.equal(mat.include, true);
  assert.doesNotMatch(toShopifyItem(product("sleeve", "3926.90"), DEFAULT_SHOPIFY_SETTINGS, {}).description, /sealed/i);
});
