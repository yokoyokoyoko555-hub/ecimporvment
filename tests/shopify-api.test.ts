import test from "node:test";
import assert from "node:assert/strict";
import { forgetOnlineStore, registerShopifyProduct, retryWait, sameSku, shopifyGraphql, toProductSetInput } from "../lib/shopify-api";

retryWait.ms = 0;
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
  // 前に保存した「Torecabinks」は、店の書き方「TorecaBinks」にそろえる
  assert.equal(DEFAULT_SHOPIFY_SETTINGS.vendor, "TorecaBinks");
  assert.equal(pickShopifySettings({ vendor: "Torecabinks" }).vendor, "TorecaBinks");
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
  // オンラインストアの販売チャネルは覚えておき、2つ目からは問い合わせない
  calls.length = 0;
  await registerShopifyProduct(psa, DEFAULT_SHOPIFY_SETTINGS, fake(false));
  assert.deepEqual(calls, ["productVariants", "productSet", "publishablePublish"]);
  forgetOnlineStore();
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

test("混んでいる（429・503）・通信の失敗は待ってやり直す。商品を作る呼び出しは、途中で切れた（502）ときはやり直さない", async () => {
  process.env.SHOPIFY_SHOP = "shop"; process.env.SHOPIFY_CLIENT_ID = "id"; process.env.SHOPIFY_CLIENT_SECRET = "secret";
  const run = (answers: (number | "network")[]) => {
    let sent = 0;
    const fake = (async (url: string | URL | Request) => {
      if (String(url).endsWith("/oauth/access_token")) return new Response(JSON.stringify({ access_token: "t", expires_in: 86400 }));
      const answer = answers[Math.min(sent, answers.length - 1)];
      sent += 1;
      if (answer === "network") throw new TypeError("fetch failed");
      if (answer !== 200) return new Response("busy", { status: answer });
      return new Response(JSON.stringify({ data: { ok: true } }));
    }) as typeof fetch;
    return { fake, count: () => sent };
  };
  const read = run([429, 503, "network", 200]);
  assert.deepEqual(await shopifyGraphql("{shop{id}}", {}, read.fake), { ok: true });
  assert.equal(read.count(), 4);

  const busyWrite = run([429, 200]);
  assert.deepEqual(await shopifyGraphql("mutation{x}", {}, busyWrite.fake), { ok: true });
  assert.equal(busyWrite.count(), 2);

  const brokenWrite = run([502, 200]);
  await assert.rejects(shopifyGraphql("mutation{x}", {}, brokenWrite.fake), /502/);
  assert.equal(brokenWrite.count(), 1);

  const lostWrite = run(["network", 200]);
  await assert.rejects(shopifyGraphql("mutation{x}", {}, lostWrite.fake), /つながりません/);
  assert.equal(lostWrite.count(), 1);

  const down = run([503]);
  await assert.rejects(shopifyGraphql("{shop{id}}", {}, down.fake), /503/);
  assert.equal(down.count(), 4);
});

test("権限がないと言われたら、トークンを1回だけ取り直す（アプリに権限を足す前に取ったトークンを使い続けない）", async () => {
  process.env.SHOPIFY_SHOP = "shop"; process.env.SHOPIFY_CLIENT_ID = "id"; process.env.SHOPIFY_CLIENT_SECRET = "secret"; process.env.SHOPIFY_LOCATION_ID = "1";
  let tokens = 0;
  const fake = (grantAfter: number) => (async (url: string | URL | Request, init?: RequestInit) => {
    if (String(url).endsWith("/oauth/access_token")) { tokens += 1; return new Response(JSON.stringify({ access_token: `t${tokens}`, expires_in: 86400 })); }
    const token = (init?.headers as Record<string, string>)["X-Shopify-Access-Token"];
    if (Number(token.slice(1)) < grantAfter)
      return new Response(JSON.stringify({ errors: [{ message: "Access denied for themes field.", extensions: { code: "ACCESS_DENIED" } }] }));
    return new Response(JSON.stringify({ data: { ok: true } }));
  }) as typeof fetch;

  // ためておいたトークン（権限を足す前）→ 取り直したトークンで通る
  const before = tokens;
  await shopifyGraphql("{ ok }", {}, fake(0));
  const start = tokens;
  assert.deepEqual(await shopifyGraphql("{ ok }", {}, fake(start + 1)), { ok: true });
  assert.equal(tokens, start + 1);
  assert.ok(tokens > before);
  // 取り直しても権限がなければ、1回でやめて権限がないと伝える
  await assert.rejects(shopifyGraphql("{ ok }", {}, fake(Infinity)), /権限がありません/);
  assert.equal(tokens, start + 2);
});
