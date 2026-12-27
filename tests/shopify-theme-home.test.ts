import test from "node:test";
import assert from "node:assert/strict";
import { applyHomeRows, readHomeRows } from "../lib/shopify-theme-home";
import type { HeaderGroup } from "../lib/shopify-theme-banner";

const products = (collection: string, title = "") => ({ type: "binks-products", settings: { title, collection, limit: 12, show_empty: false } });
const home = (): HeaderGroup => ({
  sections: {
    news: { type: "binks-news", settings: { title: "News", blog: "news", limit: 5 } },
    op_18: products("op-18"),
    sale: products("sale", "★SALE★"),
    psa_graded: products("psa-graded"),
  },
  order: ["news", "op_18", "sale", "psa_graded"],
});
const all = (group: HeaderGroup) => readHomeRows(group).map(({ key, collection, disabled }) => ({ key, collection, disabled }));

test("トップページの段を上から読む（商品の段は一覧のハンドル・見出し・件数、隠した段は disabled）", () => {
  const group = home();
  (group.sections.sale as { disabled?: boolean }).disabled = true;
  assert.deepEqual(readHomeRows(group).map((row) => [row.key, row.type, row.collection, row.title, row.disabled]), [
    ["news", "binks-news", "", "News", false],
    ["op_18", "binks-products", "op-18", "", false],
    ["sale", "binks-products", "sale", "★SALE★", true],
    ["psa_graded", "binks-products", "psa-graded", "", false],
  ]);
});

test("一覧の入れ替え・並べ替え・隠す: 入れ替えた段は見出しを空にして一覧の名前を出す。もとの形は変えない", () => {
  const group = home();
  const rows = all(group);
  const next = applyHomeRows(group, [
    { ...rows[0] },
    { ...rows[2], collection: "op-19" },
    { ...rows[1], disabled: true },
    { ...rows[3] },
  ], new Set(["op-18", "op-19", "sale", "psa-graded"]));
  assert.deepEqual(next.order, ["news", "sale", "op_18", "psa_graded"]);
  assert.deepEqual(next.sections.sale.settings, { title: "", collection: "op-19", limit: 12, show_empty: false });
  assert.equal((next.sections.op_18 as { disabled?: boolean }).disabled, true);
  // 見出しは入れ替えた段だけ空にする。もとの形はそのまま
  assert.equal(home().sections.sale.settings?.title, "★SALE★");
  assert.equal(group.sections.sale.settings?.collection, "sale");
  assert.deepEqual(group.order, ["news", "op_18", "sale", "psa_graded"]);
  // 出し直すと disabled を消す
  const shown = applyHomeRows(next, all(next).map((row) => ({ ...row, disabled: false })));
  assert.equal("disabled" in shown.sections.op_18, false);
});

test("段が足りない・余分・重なり、店にない一覧、商品の段でない段の入れ替え、変なハンドルは止める", () => {
  const group = home();
  const rows = all(group);
  for (const bad of [rows.slice(1), [...rows, { key: "x" }], [rows[0], rows[0], rows[1], rows[2]], [...rows.slice(0, 3), { key: "x" }]])
    assert.throws(() => applyHomeRows(group, bad), /読み直して/);
  assert.throws(() => applyHomeRows(group, rows.map((row, i) => (i === 1 ? { ...row, collection: "op-99" } : row)), new Set(["op-18"])), /店にありません/);
  assert.throws(() => applyHomeRows(group, rows.map((row, i) => (i === 0 ? { ...row, collection: "op-19" } : row))), /商品の段だけ/);
  assert.throws(() => applyHomeRows(group, rows.map((row, i) => (i === 1 ? { ...row, collection: "../x" } : row))), /正しくありません/);
  // 同じ一覧のままなら見出しは変えない
  assert.equal(applyHomeRows(group, rows).sections.sale.settings?.title, "★SALE★");
});

test("段を足す・消す: 足した段は商品の段の形で新しい key、消した段はなくなる。お知らせは消せない。足した段は一覧が要る", () => {
  const group = home();
  const rows = [
    { key: "news" }, { key: "new:1", collection: "ST-37" }, { key: "op_18" }, { key: "psa_graded" }, { key: "new:2", collection: "st-38", disabled: true },
  ];
  const next = applyHomeRows(group, rows, new Set(["op-18", "sale", "psa-graded", "st-37", "st-38"]), ["sale"], (i) => `added_${i}`);
  assert.deepEqual(next.order, ["news", "added_1", "op_18", "psa_graded", "added_4"]);
  assert.equal(next.sections.sale, undefined);
  assert.deepEqual(next.sections.added_1, { type: "binks-products", settings: { title: "", collection: "st-37", limit: 12, show_empty: false } });
  assert.equal((next.sections.added_4 as { disabled?: boolean }).disabled, true);
  // もとの形は変えない
  assert.deepEqual(group.order, ["news", "op_18", "sale", "psa_graded"]);
  // 消す段と残す段の両方にある・どちらにもない段がある → ほかで変わったとみて止める
  assert.throws(() => applyHomeRows(group, [{ key: "news" }, { key: "op_18" }, { key: "sale" }, { key: "psa_graded" }], undefined, ["sale"]), /読み直して/);
  assert.throws(() => applyHomeRows(group, [{ key: "news" }, { key: "op_18" }], undefined, ["sale"]), /読み直して/);
  assert.throws(() => applyHomeRows(group, [{ key: "op_18" }, { key: "sale" }, { key: "psa_graded" }], undefined, ["news"]), /商品の段だけ/);
  assert.throws(() => applyHomeRows(group, [...all(group), { key: "new:1", collection: "" }]), /一覧を選んで/);
  assert.throws(() => applyHomeRows(group, [...all(group), { key: "new:1", collection: "op-99" }], new Set(["op-18"])), /店にありません/);
  const many = Array.from({ length: 22 }, (_, i) => ({ key: `new:${i}`, collection: "op-18" }));
  assert.throws(() => applyHomeRows(group, [...all(group), ...many]), /25 段まで/);
});
