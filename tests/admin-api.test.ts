import test from "node:test";
import assert from "node:assert/strict";
import { adminReady, exportedFlags, registerProductsToAdmin, resultMessage, toAdminProduct } from "../lib/admin-api";
import { DEFAULT_SHOPIFY_SETTINGS } from "../lib/shopify-csv";
import { specialProductSchema, type SpecialProduct } from "../lib/special-products";

const saved = (draft: Record<string, unknown>): SpecialProduct => ({
  ...specialProductSchema.parse({
    game: "ワンピースカード", language: "ja", price: 50000, overseas_price: null, cost: 30000, quantity: 1, weight: null,
    images: ["https://cf.example/api/psa-images/0123456789abcdef0123456789abcdef.jpg"], kind: "psa", code: "PSA-12345678",
    name: "モンキー・D・ルフィ", card_number: "OP09-119", features: "スーパーパラレル", cert_number: "12345678", grade: "10", ...draft,
  }),
  id: "7", smaregi_exported_at: null, shopify_exported_at: null, ochanoko_exported_at: null, updated_at: "",
});

test("admin に送る形: スマレジの商品名・部門は「スマレジ用CSV」と同じ。Shopify は在庫なしの形", () => {
  const built = toAdminProduct(saved({}), DEFAULT_SHOPIFY_SETTINGS, {});
  assert.notEqual(typeof built, "string");
  if (typeof built === "string") return;
  assert.equal(built.code, "PSA-12345678");
  assert.ok(built.department_id > 0);
  assert.deepEqual([built.price, built.cost, built.quantity, built.category, built.sub_category], [50000, 30000, 1, "鑑定品", "PSA"]);
  assert.equal(built.shopify.register, true);
  assert.deepEqual(built.shopify.product_set_input?.variants[0].inventoryQuantities, []);
  assert.equal(built.shopify.product_set_input?.variants[0].sku, "PSA-12345678");
});

test("admin に送る形: HS コードのないファイルは Shopify には出さず、スマレジと admin にだけ入れる。スマレジで使えない文字は止める", () => {
  const file = toAdminProduct(saved({ kind: "box", box_type: "file", code: "FILE-1", name: "ファイル", cert_number: "", grade: "", card_number: "" }), DEFAULT_SHOPIFY_SETTINGS, {});
  assert.ok(typeof file !== "string" && !file.shopify.register && /HSコード/.test(file.shopify.skip ?? ""));
  const broken = toAdminProduct(saved({ name: "ルフィ🏴‍☠️" }), DEFAULT_SHOPIFY_SETTINGS, {});
  assert.match(String(broken), /スマレジで使えない文字/);
});

test("admin への送信: 合言葉を付けて送り、結果を返す。エラーは理由付きで止める", async () => {
  process.env.ADMIN_API_URL = "https://admin.example/";
  process.env.CARDFLOW_API_TOKEN = "x".repeat(40);
  assert.equal(adminReady(), true);
  let sent: { url: string; auth: string; body: { operator: string; products: unknown[] } } | null = null;
  const ok = (async (url: string | URL | Request, init?: RequestInit) => {
    sent = { url: String(url), auth: String((init?.headers as Record<string, string>).Authorization), body: JSON.parse(String(init?.body)) };
    return new Response(JSON.stringify({ results: [{ code: "A", ok: true }] }));
  }) as typeof fetch;
  const built = toAdminProduct(saved({}), DEFAULT_SHOPIFY_SETTINGS, {});
  if (typeof built === "string") throw new Error(built);
  assert.deepEqual(await registerProductsToAdmin([built], "yokoyama", ok), [{ code: "A", ok: true }]);
  assert.equal(sent!.url, "https://admin.example/api/cardflow/products/register");
  assert.equal(sent!.auth, `Bearer ${"x".repeat(40)}`);
  assert.equal(sent!.body.operator, "yokoyama");

  const denied = (async () => new Response(JSON.stringify({ error: "合言葉が違います" }), { status: 401 })) as unknown as typeof fetch;
  await assert.rejects(registerProductsToAdmin([built], "x", denied), /401.*合言葉が違います/);
  const down = (async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch;
  await assert.rejects(registerProductsToAdmin([built], "x", down), /admin につながりません/);
  process.env.ADMIN_API_URL = "";
  assert.equal(adminReady(), false);
});

test("結果: スマレジは作れた・もうあったら登録済み。Shopify はオンラインストアに出せたときだけ登録済み", () => {
  assert.deepEqual(exportedFlags({ code: "A", ok: true, smaregi: { status: "created" }, shopify: { status: "created_and_linked", published: true } }), { smaregi: true, shopify: true });
  assert.deepEqual(exportedFlags({ code: "A", ok: true, smaregi: { status: "exists" }, shopify: { status: "created_and_linked", published: false } }), { smaregi: true, shopify: false });
  assert.deepEqual(exportedFlags({ code: "A", ok: true, smaregi: { status: "created" }, shopify: { status: "failed", ok: false, error: "x" } }), { smaregi: true, shopify: false });
  assert.deepEqual(exportedFlags({ code: "A", ok: false, error: "x" }), { smaregi: false, shopify: false });
  assert.match(resultMessage({ code: "A", ok: true, smaregi: { status: "created" }, shopify: { status: "failed", ok: false, error: "落ちている" } }), /もう一度押すと Shopify から続けます/);
  // 価格がないので価格待ち → 登録済みにする。価格を送れなかった → もう一度押せるように登録済みにしない
  const waiting = { code: "A", ok: true, smaregi: { status: "created" }, shopify: { status: "created_and_linked", published: true, enabled: false, price_missing: true } };
  const priceFailed = { code: "A", ok: true, smaregi: { status: "linked" }, shopify: { status: "linked", published: true, enabled: false, price_missing: false } };
  assert.deepEqual(exportedFlags(waiting), { smaregi: true, shopify: true });
  assert.deepEqual(exportedFlags(priceFailed), { smaregi: true, shopify: false });
  assert.match(resultMessage(waiting), /価格がない/);
  assert.doesNotMatch(resultMessage(priceFailed), /価格がない/);
  assert.match(resultMessage(priceFailed), /価格を送れなかった/);
});

test("admin に送る形: カテゴリ・サブカテゴリはおちゃのこと同じ。スリーブなどは既存の商品から取り、なければ止める", () => {
  const sleeve = saved({ kind: "box", box_type: "sleeve", code: "SV10-118", name: "スリーブ", cert_number: "", grade: "", card_number: "", hs_code: "3926.90" });
  assert.match(String(toAdminProduct(sleeve, DEFAULT_SHOPIFY_SETTINGS, {})), /最新版CSV/);
  const built = toAdminProduct(sleeve, DEFAULT_SHOPIFY_SETTINGS, {}, { sleeve: { name: "", description: "x", category: "サプライ", subcategory: "スリーブ" } });
  assert.ok(typeof built !== "string");
  assert.deepEqual([built.category, built.sub_category], ["サプライ", "スリーブ"]);
  const box = toAdminProduct(saved({ kind: "box", box_type: "case", code: "CTN-1", name: "神の支配", cert_number: "", grade: "", card_number: "" }), DEFAULT_SHOPIFY_SETTINGS, {});
  assert.ok(typeof box !== "string");
  assert.deepEqual([box.category, box.sub_category], ["未開封品", "カートン"]);
});
