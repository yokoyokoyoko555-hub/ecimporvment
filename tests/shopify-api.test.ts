import test from "node:test";
import assert from "node:assert/strict";
import { registerShopifyProduct, sameSku, toProductSetInput } from "../lib/shopify-api";
import { DEFAULT_SHOPIFY_SETTINGS, pickShopifySettings } from "../lib/shopify-csv";
import { specialProductSchema, toShopifyItem } from "../lib/special-products";

const psa = toShopifyItem({
  ...specialProductSchema.parse({
    game: "ワンピースカード", language: "ja", price: 50000, overseas_price: null, cost: null, quantity: 1, weight: null,
    images: ["https://e.com/api/psa-images/aaaa.jpg"], kind: "psa", code: "PSA-12345678", name: "モンキー・D・ルフィ",
    card_number: "OP09-119", features: "スーパーパラレル", cert_number: "12345678", grade: "10",
  }), id: "7", smaregi_exported_at: null, shopify_exported_at: null, ochanoko_exported_at: null, updated_at: "",
}, DEFAULT_SHOPIFY_SETTINGS, {});

test("Shopifyに直接登録する形: SKU・価格・在庫・重さ・HSコード・原産国・写真を1つにまとめる", () => {
  const input = toProductSetInput(psa, DEFAULT_SHOPIFY_SETTINGS, "123");
  const variant = input.variants[0];
  assert.equal(variant.sku, "PSA-12345678");
  assert.equal(variant.price, "50000");
  assert.deepEqual(variant.inventoryQuantities, [{ locationId: "gid://shopify/Location/123", name: "available", quantity: 1 }]);
  assert.deepEqual(variant.inventoryItem.measurement, { weight: { value: 120, unit: "GRAMS" } });
  assert.equal(variant.inventoryItem.harmonizedSystemCode, "9504.40");
  assert.equal(variant.inventoryItem.countryCodeOfOrigin, "JP");
  assert.equal(input.productType, "Graded Card");
  assert.equal(input.status, "DRAFT");
  assert.deepEqual(input.files.map((file) => file.originalSource), ["https://e.com/api/psa-images/aaaa.jpg"]);
  assert.doesNotMatch(input.handle, /12345678/);
  // 日本語版以外は原産国を入れない
  const english = toProductSetInput({ ...psa, language: "English" }, DEFAULT_SHOPIFY_SETTINGS, "123");
  assert.equal("countryCodeOfOrigin" in english.variants[0].inventoryItem, false);
});

test("画面の設定は、型が合う項目だけ使い、在庫・価格の決まりは変えさせない", () => {
  const settings = pickShopifySettings({ status: "active", markup: 50, hsCode: 1, vendor: "X" });
  assert.equal(settings.status, "active");
  assert.equal(settings.vendor, "X");
  assert.equal(settings.markup, 0);
  assert.equal(settings.hsCode, "9504.40");
});

test("同じSKUの商品がShopifyにあれば作らない。作ったらオンラインストアに出す", async () => {
  process.env.SHOPIFY_SHOP = "shop"; process.env.SHOPIFY_CLIENT_ID = "id"; process.env.SHOPIFY_CLIENT_SECRET = "secret"; process.env.SHOPIFY_LOCATION_ID = "1";
  const calls: string[] = [];
  const fake = (existing: boolean) => (async (url: string | URL | Request, init?: RequestInit) => {
    if (String(url).endsWith("/oauth/access_token")) return new Response(JSON.stringify({ access_token: "t", expires_in: 86400 }));
    const { query } = JSON.parse(String(init?.body));
    calls.push(query.match(/(productVariants|productSet|publications|publishablePublish)/)?.[1] ?? "?");
    if (query.includes("productVariants"))
      return new Response(JSON.stringify({ data: { productVariants: { nodes: existing ? [{ sku: psa.code.toUpperCase(), product: { id: "gid://p/1", handle: "h" } }] : [{ sku: `${psa.code}dmg`, product: { id: "gid://p/9", handle: "other" } }] } } }));
    if (query.includes("productSet"))
      return new Response(JSON.stringify({ data: { productSet: { product: { id: "gid://p/2", handle: "h2" }, userErrors: [] } } }));
    if (query.includes("publishablePublish")) return new Response(JSON.stringify({ data: { publishablePublish: { userErrors: [] } } }));
    return new Response(JSON.stringify({ data: { publications: { nodes: [{ id: "gid://pub/1", name: "Online Store" }] } } }));
  }) as typeof fetch;

  assert.equal((await registerShopifyProduct(psa, DEFAULT_SHOPIFY_SETTINGS, fake(true))).result, "exists");
  assert.deepEqual(calls, ["productVariants"]);
  calls.length = 0;
  const created = await registerShopifyProduct(psa, DEFAULT_SHOPIFY_SETTINGS, fake(false));
  assert.deepEqual([created.result, created.published], ["created", true]);
  assert.deepEqual(calls, ["productVariants", "productSet", "publications", "publishablePublish"]);
});

test("SKU は完全に同じものだけを「もうある」とする（OP01001-01 と OP01001-01dmg を間違えない）", () => {
  const nodes = [
    { sku: "OP01001-01dmg", product: { id: "gid://p/1", handle: "a" } },
    { sku: "op01001-01", product: { id: "gid://p/2", handle: "b" } },
  ];
  assert.equal(sameSku(nodes, "OP01001-01")?.id, "gid://p/2");
  assert.equal(sameSku(nodes.slice(0, 1), "OP01001-01"), undefined);
  assert.equal(sameSku([{ sku: null, product: { id: "x", handle: "x" } }], "BOX-OP18"), undefined);
});
