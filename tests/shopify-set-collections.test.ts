import test from "node:test";
import assert from "node:assert/strict";
import {
  addSetToMenu, collectionCreateInput, describeResult, ensureSetCollections, menuInput, setCollectionsMode, setTagsFrom, setTitle, type MenuItem,
} from "../lib/shopify-set-collections";

const link = (title: string, url: string, items: MenuItem[] = [], id?: string): MenuItem => ({ id, title, type: "HTTP", url, items });
const menu = (): MenuItem[] => [
  link("All products", "/collections/all", [], "gid://m/1"),
  link("Booster Pack", "#", [
    link("Booster Pack (All Items)", "/collections/booster-pack"),
    link("The Dominance of God OP-18", "/collections/op-18"),
    link("The World's Strongest Warriors OP-17", "/collections/op-17"),
  ], "gid://m/2"),
  link("Starter Deck", "#", [
    link("Starter Deck (All Items)", "/collections/starter-deck"),
    link("Baroque Works ST-38", "/collections/st-38"),
    link("Red/Blue Monkey.D.Luffy ST-37", "/collections/st-37"),
  ]),
  link("Extra Booster", "#", [link("Extra Booster (All Items)", "/collections/extra-booster")]),
];

test("弾のタグ: OP・EB・PRB・ST と番号だけを拾い、大文字にそろえる。種類やレアリティのタグは拾わない", () => {
  assert.deepEqual(setTagsFrom(["Booster Pack", "OP-19", "op-19", "ST-39", "SR", "OP19-001", "P-001", "PRB-03", "EB-06"]), ["OP-19", "ST-39", "PRB-03", "EB-06"]);
});

test("名前: 英語の弾名＋コード。英語名がわからない弾はコードだけ", () => {
  assert.equal(setTitle("OP-18"), "The Dominance of God OP-18");
  assert.equal(setTitle("OP-99"), "OP-99");
});

test("切りかえ: on と dry_run のときだけ動く", () => {
  assert.equal(setCollectionsMode({ SHOPIFY_SET_COLLECTIONS: "ON" }), "on");
  assert.equal(setCollectionsMode({ SHOPIFY_SET_COLLECTIONS: "dry_run" }), "dry_run");
  assert.equal(setCollectionsMode({}), "off");
  assert.equal(setCollectionsMode({ SHOPIFY_SET_COLLECTIONS: "yes" }), "off");
});

test("メニュー: 新しい弾はグループの中の、番号の小さい弾の前（(All Items) の下）に入る。ほかの項目と id は残す", () => {
  const next = addSetToMenu(menu(), "OP-19")!;
  assert.deepEqual(next[1].items.map((i) => i.url), ["/collections/booster-pack", "/collections/op-19", "/collections/op-18", "/collections/op-17"]);
  assert.equal(next[1].items[1].title, "OP-19");
  assert.equal(next[1].id, "gid://m/2");
  assert.deepEqual(next[0], menu()[0]);
  // 間の番号（抜けていた弾）は、その位置に入る
  const middle = addSetToMenu(menu(), "ST-36", "Some ST-36")!;
  assert.deepEqual(middle[2].items.map((i) => i.url), ["/collections/starter-deck", "/collections/st-38", "/collections/st-37", "/collections/st-36"]);
  // 弾のリンクがまだないグループは (All Items) の下
  assert.deepEqual(addSetToMenu(menu(), "EB-06")![3].items.map((i) => i.url), ["/collections/extra-booster", "/collections/eb-06"]);
});

test("メニュー: もうある弾・グループがない種類・弾でないタグは足さない", () => {
  assert.equal(addSetToMenu(menu(), "OP-18"), null);
  assert.equal(addSetToMenu(menu(), "PRB-03"), null);
  assert.equal(addSetToMenu(menu(), "Booster Pack"), null);
});

test("送る形: 今ある項目は id を残し、HTTP は url を入れる", () => {
  const input = menuInput(addSetToMenu(menu(), "OP-19")!);
  assert.deepEqual(input[0], { id: "gid://m/1", title: "All products", type: "HTTP", url: "/collections/all", items: [] });
  assert.deepEqual((input[1].items as Record<string, unknown>[])[1], { title: "OP-19", type: "HTTP", url: "/collections/op-19", items: [] });
});

test("一覧を作る中身: handle は小文字、手動並び、タグで集める", () => {
  assert.deepEqual(collectionCreateInput("OP-18"), {
    title: "The Dominance of God OP-18",
    handle: "op-18",
    sortOrder: "MANUAL",
    sources: [{ source: { title: "The Dominance of God OP-18", inclusion: { matchType: "ALL", conditions: [{ productTag: { relation: "TAGGED_WITH", values: ["OP-18"], matchType: "ANY" } }] } } }],
  });
});

test("切りかえが off なら店に問い合わせもしない", async () => {
  const result = await ensureSetCollections({ env: {} });
  assert.deepEqual(result, { mode: "off", planned: [], created: [], skipped: [] });
  assert.equal(describeResult(result), "");
});
