import test from "node:test";
import assert from "node:assert/strict";
import { japaneseTitle, parseSetCodeList, pickExistingBox, specialProductSchema, suggestCode, type ExistingBoxRow } from "../lib/special-products";

test("まとめて取得: 弾のコードの並びを読む（〜でつなぐと続きの弾、区切りは , 、 空白 改行、同じものは1つ）", () => {
  assert.deepEqual(parseSetCodeList("OP-01〜OP-03, eb1\nprb-01、OP02"), { codes: ["OP-01", "OP-02", "OP-03", "EB-01", "PRB-01"], errors: [] });
  assert.deepEqual(parseSetCodeList("OP01 ～ 03").codes, ["OP-01", "OP-02", "OP-03"]);
  assert.deepEqual(parseSetCodeList("OP-01~EB-02 ルフィ OP-05~OP-03").errors, ["OP-01~EB-02", "ルフィ", "OP-05~OP-03"]);
  assert.equal(parseSetCodeList("OP-01〜OP-99").errors.length, 1); // 一度に30個まで
});

const row = (product_code: string, product_name: string, change: Partial<ExistingBoxRow> = {}): ExistingBoxRow =>
  ({ product_code, product_name, sale_price: 30000, is_damaged: false, ...change });
const title = (set_code: string, name: string, box_type: "box" | "case" = "box") => japaneseTitle({
  kind: "box", code: "", game: "ワンピースカード", language: "ja", name, set_code, card_number: "", features: "", cert_number: "", grade: "", box_type, shrink: true, title_ja: "",
});

test("まとめて取得: おちゃのこの既存の商品から、弾の BOX を選ぶ（傷あり・ほかの言語・ほかの弾・カートンは除く）", () => {
  const rows = [
    row("4570117950001", "OP01『ROMANCE DAWN』未開封BOX", { sale_price: 42000 }),
    row("4570117950001dmg", "OP01『ROMANCE DAWN』未開封BOX【傷あり】", { is_damaged: true }),
    row("BOX-OP01EN", "OP01『ROMANCE DAWN』未開封BOX【英語版】"),
    row("CTN-OP01", "OP01『ROMANCE DAWN』未開封カートン"),
    row("BOX-OP10", "OP10『王族の血統』未開封BOX"),
    row("BOX-OP011", "OP011 未開封BOX"),
  ];
  const found = pickExistingBox(rows, "OP-01", "box", title("OP-01", "ROMANCE DAWN"));
  assert.deepEqual(found.match, { code: "4570117950001", name: "OP01『ROMANCE DAWN』未開封BOX", price: 42000 });
  assert.equal(pickExistingBox(rows, "OP-01", "case", title("OP-01", "ROMANCE DAWN", "case")).match?.code, "CTN-OP01");
  // 名前の形が違っても（ハイフン・空白・「」）、弾のコードと「未開封」「BOX」で見つける
  assert.equal(pickExistingBox([row("X1", "ワンピースカード 【OP-02】 頂上決戦 未開封 BOX")], "OP-02", "box", title("OP-02", "頂上決戦")).match?.code, "X1");
  assert.deepEqual(pickExistingBox(rows, "OP-03", "box", title("OP-03", "強大な敵")), { match: null, candidates: [] });
});

test("まとめて取得: 弾の BOX がいくつもあるときは、名前が同じものだけ選ぶ。決まらなければ候補を返す", () => {
  const rows = [row("A1", "OP05『新時代の主役』未開封BOX"), row("A2", "OP05『新時代の主役』未開封BOX 再販")];
  assert.equal(pickExistingBox(rows, "OP-05", "box", title("OP-05", "新時代の主役")).match?.code, "A1");
  const unclear = pickExistingBox(rows, "OP-05", "box", "OP05 未開封BOX");
  assert.equal(unclear.match, null);
  assert.deepEqual(unclear.candidates.map((item) => item.code), ["A1", "A2"]);
});

test("既存の商品につなぐ印は、入れなければ「なし」になる", () => {
  const parsed = specialProductSchema.parse({
    kind: "box", code: "4570117950001", game: "ワンピースカード", language: "ja", name: "ROMANCE DAWN", set_code: "OP-01", box_type: "box",
    price: 42000, overseas_price: null, cost: null, quantity: 0, weight: null, images: [],
  });
  assert.equal(parsed.existing_product, false);
  assert.equal(specialProductSchema.parse({ ...parsed, existing_product: true }).existing_product, true);
});

test("BOX の商品コードの案は店の決まり（BOX17・BOXEB05・BOXPRB01）。カートンは今のまま", () => {
  const code = (set_code: string, box_type: "box" | "case" = "box", language: "ja" | "en" = "ja") =>
    suggestCode({ kind: "box", cert_number: "", box_type, set_code, language });
  assert.deepEqual(["OP-17", "OP-01", "EB-05", "PRB-01"].map((set) => code(set)), ["BOX17", "BOX01", "BOXEB05", "BOXPRB01"]);
  assert.equal(code("OP-18", "box", "en"), "BOX18-EN");
  assert.equal(code("OP-18", "case"), "CTN-OP18");
});

test("スマレジにある既存の BOX の名前（OP01『…』未開封BOX・PRB-01『…』未開封BOX）を、弾のコードで見つける", () => {
  const rows = [
    row("BOX01", "OP01『ROMANCE DAWN』未開封BOX", { sale_price: 40000, store_stock: 2, office_stock: 1, cost: 25000, has_image: false }),
    row("BOXPRB01", "PRB-01『THE BEST』未開封BOX", { sale_price: 25000, store_stock: 0, office_stock: 0, cost: null, has_image: true }),
    row("BOXEB03", "EB03『ヒロインズエディション』未開封BOX"),
  ];
  assert.deepEqual(pickExistingBox(rows, "OP-01", "box", title("OP-01", "ROMANCE DAWN")).match,
    { code: "BOX01", name: "OP01『ROMANCE DAWN』未開封BOX", price: 40000, store_stock: 2, office_stock: 1, cost: 25000, has_image: false });
  assert.equal(pickExistingBox(rows, "PRB-01", "box", title("PRB-01", "ONE PIECE CARD THE BEST")).match?.code, "BOXPRB01");
  // 名前が CardFlow と違っても（英語の名前など）、弾のコードで1つに決まれば使う
  assert.equal(pickExistingBox(rows, "EB-03", "box", title("EB-03", "Heroines Edition")).match?.code, "BOXEB03");
});
