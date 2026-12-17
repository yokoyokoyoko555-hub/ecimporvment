import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { compareProducts, planMoves, productRefFromWebhook, validWebhook, type SortProduct } from "../lib/shopify-sort";

const p = (id: string, tags: string[], stock = 1, extra: Partial<SortProduct> = {}): SortProduct =>
  ({ id, handle: id.toLowerCase(), productType: "Single Card", tags, totalInventory: stock, ...extra });

test("並び: 未開封 → PSA → レアリティの高い順 → 型番順。傷ありは同じカードの後ろ、売り切れは一番後ろ", () => {
  const products = [
    p("c", ["C", "OP18-010"]),
    p("sold", ["SR", "OP18-001"], 0),
    p("sr2", ["SR", "OP18-020"]),
    p("box", [], 1, { productType: "Sealed Product" }),
    p("sr1-dmg", ["SR", "OP18-005"], 1, { variants: { nodes: [{ sku: "OP18-005-DMG" }] } }),
    p("sr1", ["SR", "OP18-005"], 1, { variants: { nodes: [{ sku: "OP18-005" }] } }),
    p("psa", [], 1, { productType: "Graded Card" }),
    p("sp", ["SP", "OP13-012"]),
    p("leader", ["Leader", "OP18-001"]),
  ];
  assert.deepEqual([...products].sort(compareProducts).map((x) => x.id), ["box", "psa", "sp", "sr1", "sr1-dmg", "sr2", "c", "leader", "sold"]);
});

const apply = (list: string[], moves: { id: string; newPosition: number }[]) => {
  const out = [...list];
  for (const move of moves) { out.splice(out.indexOf(move.id), 1); out.splice(move.newPosition, 0, move.id); }
  return out;
};

test("移動: 1つ売り切れたら1回だけ動かし、どんな並びからでも目標の並びになる", () => {
  const want = Array.from({ length: 30 }, (_, i) => `p${i}`);
  const current = [want[29], ...want.slice(0, 29)];
  assert.equal(planMoves(current, want).length, 1);
  assert.deepEqual(apply(current, planMoves(current, want)), want);
  let seed = 7;
  const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let round = 0; round < 300; round += 1) {
    const shuffled = [...want].sort(() => rand() - 0.5);
    assert.deepEqual(apply(shuffled, planMoves(shuffled, want)), want);
  }
  assert.equal(planMoves(want, want).length, 0);
});

test("知らせ: 連携アプリのシークレットの署名だけ受け付け、在庫と新しい商品から並べ直す商品を出す", () => {
  const body = JSON.stringify({ inventory_item_id: 123, available: 0 });
  const sign = (secret: string) => createHmac("sha256", secret).update(body).digest("base64");
  assert.equal(validWebhook(body, sign("s3cret"), "s3cret"), true);
  assert.equal(validWebhook(body, sign("other"), "s3cret"), false);
  assert.equal(validWebhook(body, null, "s3cret"), false);
  assert.equal(validWebhook(body, sign("s3cret"), ""), false);
  assert.deepEqual(productRefFromWebhook("inventory_levels/update", JSON.parse(body)), { inventoryItem: "gid://shopify/InventoryItem/123" });
  assert.deepEqual(productRefFromWebhook("products/create", { admin_graphql_api_id: "gid://shopify/Product/9" }), { product: "gid://shopify/Product/9" });
  assert.equal(productRefFromWebhook("orders/create", {}), null);
});
