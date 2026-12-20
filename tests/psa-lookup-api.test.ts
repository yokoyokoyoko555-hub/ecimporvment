import test from "node:test";
import assert from "node:assert/strict";
import { validApiToken } from "../lib/shopify-convert-api";
import { isPublicPath } from "../lib/auth-rules";
import { PsaError } from "../lib/psa";
import { adminErrorFor, lookupPsaForAdmin, opaqueId, type SavePsaImage } from "../lib/psa-lookup";
import { ochanokoSubcategory } from "../lib/special-products";

// admin の買取画面から呼ぶ PSA の検索（POST /api/psa/lookup-for-admin）。PSA・写真・DB は差し替える（本物にはつながない）

const TOKEN = "t".repeat(40);
const label = {
  IsValidRequest: true, ServerMessage: "Request successful",
  PSACert: {
    CertNumber: "12345678", Year: "2024", Brand: "ONE PIECE JAPANESE OP09-EMPERORS IN THE NEW WORLD", CardNumber: "119",
    Subject: "MONKEY D. LUFFY", Variety: "ALTERNATE ART", CardGrade: "GEM MT 10",
  },
};
const imaging = { imageDetails: [
  { imageSide: "FRONT", imageSize: "large", imageUrl: "https://psa.example/front.jpg" },
  { imageSide: "BACK", imageSize: "large", imageUrl: "https://psa.example/back.jpg" },
] };

/** PSA の代わり。ラベルと写真の問い合わせに答える。status を入れるとその応答 */
function fakePsa(options: { labelStatus?: number; imagingStatus?: number } = {}) {
  const calls: string[] = [];
  const request: typeof fetch = async (input) => {
    const url = String(input);
    calls.push(url);
    const isImaging = url.includes("sections=imaging");
    const status = isImaging ? options.imagingStatus : options.labelStatus;
    if (status) return new Response(null, { status });
    return new Response(JSON.stringify(isImaging ? imaging : label), { status: 200 });
  };
  return { request, calls };
}

function deps(options: Parameters<typeof fakePsa>[0] = {}) {
  const saved: Parameters<SavePsaImage>[0][] = [];
  const psa = fakePsa(options);
  let n = 0;
  return {
    saved, psa,
    options: {
      token: "psa-key", origin: "https://cardflow.example", words: {}, secret: TOKEN,
      request: psa.request,
      download: (async () => new Response(new Uint8Array([1, 2, 3]))) as typeof fetch,
      mask: async (input: Buffer, side: "front" | "back") => Buffer.concat([Buffer.from(`${side}:`), input]),
      saveImage: (async (row) => { saved.push(row); }) as SavePsaImage,
      newId: () => (++n).toString(16).padStart(32, "0"),
    },
  };
}

test("合言葉（CARDFLOW_API_TOKEN の Bearer）がないと通さない。窓口はログインなしで届く", () => {
  assert.equal(validApiToken(`Bearer ${TOKEN}`, TOKEN), true);
  assert.equal(validApiToken("Bearer wrong", TOKEN), false);
  assert.equal(validApiToken(null, TOKEN), false);
  assert.equal(validApiToken(`Bearer ${"s".repeat(10)}`, "s".repeat(10)), false); // 短い合言葉は使わない
  assert.equal(isPublicPath("/api/psa/lookup-for-admin"), true);
  assert.equal(isPublicPath("/api/psa/other"), false);
});

test("調べると、日本語名・英語名・ぼかした写真の URL・Shopify の商品を返す", async () => {
  const { options, saved } = deps();
  const result = await lookupPsaForAdmin({ cert: "12345678", price: 45000, cost: 30000 }, options);

  assert.equal(result.code, "PSA-12345678");
  assert.equal(result.department_id, 19);
  assert.equal(result.grade, "10");
  assert.equal(result.game, "ワンピースカード");
  assert.equal(result.language, "日本語版");
  assert.equal(result.card_number, "OP09-119");
  // おちゃのこのサブカテゴリ（CSV の「サブカテゴリ」と同じ作り方）
  assert.equal(result.ochanoko_subcategory, ochanokoSubcategory({ kind: "psa", game: "ワンピースカード", set_code: "", card_number: "OP09-119" }));
  assert.equal(result.ochanoko_subcategory, "新たなる皇帝 OP-09");
  assert.match(result.title_ja, /^【PSA10】.*【パラレル】【OP09-119】$/);
  assert.match(result.title_en, /PSA 10/);
  assert.deepEqual(result.images, [
    `https://cardflow.example/api/psa-images/${"1".padStart(32, "0")}.jpg`,
    `https://cardflow.example/api/psa-images/${"2".padStart(32, "0")}.jpg`,
  ]);
  // ぼかしてから保存する（PSA の元の写真は保存しない）
  assert.deepEqual(saved.map((row) => [row.cert, row.side, row.data.toString("latin1").split(":")[0]]), [
    ["12345678", "front", "front"], ["12345678", "back", "back"],
  ]);

  assert.equal(result.shopify_register, true);
  const product = result.shopify_product_input!;
  assert.equal(product.variants[0].sku, "PSA-12345678");
  assert.deepEqual(product.variants[0].inventoryQuantities, []); // 在庫は admin が送る
  assert.equal(product.variants[0].inventoryItem.harmonizedSystemCode, "9504.40");
  assert.deepEqual(product.files.map((file) => file.originalSource), result.images);
  assert.ok(Number(product.variants[0].price) > 0);
  // Shopify の URL に鑑定番号を出さない
  assert.doesNotMatch(product.handle ?? "", /12345678/);
  assert.equal(product.handle?.endsWith(opaqueId("12345678", TOKEN)), true);
});

test("価格 0 円でも Shopify の商品を作る（価格待ち）。「価格なし」は注意に出さない", async () => {
  const { options } = deps();
  const result = await lookupPsaForAdmin({ cert: "12345678", price: 0, cost: null }, options);
  assert.equal(result.shopify_register, true);
  assert.equal(result.shopify_product_input!.variants[0].price, "0");
  assert.equal(result.warnings.includes("価格なし"), false);
});

test("写真が取れなくても止めずに、注意に出す", async () => {
  const { options, saved } = deps({ imagingStatus: 429 });
  const result = await lookupPsaForAdmin({ cert: "12345678", price: 1000, cost: null }, options);
  assert.deepEqual(result.images, []);
  assert.equal(saved.length, 0);
  assert.match(result.warnings.join(), /写真: .*25回/);
  assert.equal(result.title_ja.startsWith("【PSA10】"), true);
});

test("回数の上限は 429 の rate_limited、見つからないは 404 の not_found（admin は手入力に切り替える）", async () => {
  const limited = deps({ labelStatus: 429 });
  const caught429 = await lookupPsaForAdmin({ cert: "12345678", price: 0, cost: null }, limited.options).catch((error) => error);
  assert.deepEqual(adminErrorFor(caught429), { status: 429, body: { error: caught429.message, code: "rate_limited" } });
  assert.equal(limited.psa.calls.length, 1); // 上限なら写真は問い合わせない
  assert.equal(limited.saved.length, 0);

  const missing = deps({ labelStatus: 404 });
  const caught404 = await lookupPsaForAdmin({ cert: "12345678", price: 0, cost: null }, missing.options).catch((error) => error);
  assert.equal(adminErrorFor(caught404).status, 404);
  assert.equal(adminErrorFor(caught404).body.code, "not_found");

  assert.deepEqual(adminErrorFor(new PsaError("x", 502)).body.code, "psa_error");
  assert.deepEqual(adminErrorFor(new Error("boom")), { status: 500, body: { error: "PSAで調べられませんでした", code: "failed" } });
});

test("同じ鑑定番号なら handle の番号は同じで、合言葉が違えば変わる", () => {
  assert.equal(opaqueId("12345678", TOKEN), opaqueId("12345678", TOKEN));
  assert.notEqual(opaqueId("12345678", TOKEN), opaqueId("12345678", "x".repeat(40)));
  assert.notEqual(opaqueId("12345678", TOKEN), opaqueId("12345679", TOKEN));
});
