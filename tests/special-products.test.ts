import test from "node:test";
import assert from "node:assert/strict";
import { parseCsvRows } from "../lib/legacy-csv";
import { buildCustomsCsv, buildShopifyCsv, customsFor, DEFAULT_SHOPIFY_SETTINGS } from "../lib/shopify-csv";
import {
  japaneseTitle, lookupNames, nextNumberedCode, normalizeSetCode, reuseDescription, ochanokoImageNames, ochanokoSubcategory, readImages, specialProductSchema, suggestCode,
  notCards, ochanokoPlace, ownImageIds, smaregiDepartment, toOchanokoValues, toShopifyItem, toSmaregiRow,
} from "../lib/special-products";

const base = { game: "ワンピースカード", language: "ja", price: 50000, overseas_price: null, cost: null, quantity: 1, weight: null, images: [] };
const psa = (change = {}) => specialProductSchema.parse({
  ...base, kind: "psa", code: "psa-12345678", name: "モンキー・D・ルフィ", card_number: "OP09-119", features: "スーパーパラレル",
  cert_number: "12345678", grade: "10", ...change,
});
const box = (change = {}) => specialProductSchema.parse({
  ...base, kind: "box", code: "BOX-OP18", name: "神の支配", name_en: "The Dominance of God", set_code: "OP-18", box_type: "box", quantity: 12,
  ochanoko_category: "未開封品", ochanoko_subcategory: "その他", ...change,
});
const saved = (value: ReturnType<typeof psa>) => ({ ...value, id: "1", smaregi_exported_at: null, shopify_exported_at: null, ochanoko_exported_at: null, updated_at: "" });
const item = (value: ReturnType<typeof psa>, settings = {}) => toShopifyItem(saved(value), { ...DEFAULT_SHOPIFY_SETTINGS, ...settings }, {});

test("スマレジとShopifyに同じ商品コードで出す", () => {
  for (const value of [psa(), box()]) {
    const [header, row] = parseCsvRows(buildShopifyCsv([item(value)], DEFAULT_SHOPIFY_SETTINGS));
    assert.equal(row[header.indexOf("SKU")], value.code);
    assert.equal(toSmaregiRow(value)[2], value.code);
  }
  assert.deepEqual(toSmaregiRow(psa({ cost: 30000 })), [
    "", "19", "PSA-12345678", "【PSA10】モンキー・D・ルフィ【スーパーパラレル】【OP09-119】", "30000", "50000", "0",
  ]);
});

test("PSAの英語名・種類・鑑定番号・重さ", () => {
  const result = item(psa());
  assert.equal(result.title, "PSA 10 Monkey.D.Luffy OP09-119 Super Parallel - Japanese One Piece Card Game");
  assert.deepEqual([result.kind, result.qty, result.weight, result.price], ["psa", 1, 120, "50000"]);
  assert.match(result.tags, /Graded Card/);
  assert.match(result.tags, /OP-09/);
  // 鑑定番号は、説明にも URL（handle）にも出さない
  assert.doesNotMatch(result.description, /12345678|certification/);
  assert.doesNotMatch(result.handle, /12345678/);
  assert.match(result.handle, /^psa-op09-119-10-/);
  assert.deepEqual(result.warnings, ["写真なし"]);
  assert.match(item(psa({ language: "en" })).title, /- English One Piece Card Game$/);
});

test("BOXの商品名と言語の違い。シュリンク付き／なしは使わない", () => {
  assert.equal(japaneseTitle(box()), "OP18『神の支配』未開封BOX");
  assert.equal(japaneseTitle(box({ set_code: "OP-01", name: "ROMANCE DAWN" })), "OP01『ROMANCE DAWN』未開封BOX");
  assert.equal(japaneseTitle(box({ box_type: "case", shrink: false, language: "en" })), "OP18『神の支配』未開封カートン【英語版】");
  const result = item(box());
  assert.equal(result.title, "The Dominance of God OP-18 Booster Box - Japanese One Piece Card Game");
  assert.deepEqual([result.kind, result.qty], ["box", 12]);
  assert.match(result.tags, /Sealed Product/);
  assert.match(result.description, /Factory sealed/);
  const photos = ["https://example.com/a.jpg", "https://example.com/b.jpg"];
  assert.deepEqual([item(box({ images: photos })).images, item(box({ images: photos })).warnings], [photos, []]);
  const other = box({ shrink: false, language: "en", box_type: "case" });
  assert.equal(item(other).title, "The Dominance of God OP-18 Booster Case - English One Piece Card Game");
  assert.equal(suggestCode(other), "CTN-OP18-EN");
  // 部門IDは種類で決まる: BOX・カートン 16、ファイル 17、その他 20
  assert.deepEqual(["box", "case", "file", "other"].map((type) => toSmaregiRow(box({ box_type: type as "box" }))[1]), ["16", "16", "17", "20"]);
  const file = box({ code: "FILE-OP18", box_type: "file", name: "9ポケットファイル", name_en: "9-Pocket Binder" });
  assert.equal(japaneseTitle(file), "9ポケットファイル【OP-18】");
  assert.equal(item(file).title, "9-Pocket Binder OP-18 - Japanese One Piece Card Game");
  assert.equal(suggestCode({ ...file, box_type: "other" }), "ETC-OP18");
});

test("ファイル・その他はカードの HS コードを付けず、商品ごとに入れた HS コードを使う。なければ Shopify に出さない", () => {
  const file = box({ code: "FILE-OP18", box_type: "file", name: "9ポケットファイル", name_en: "9-Pocket Binder" });
  const blank = item(file);
  assert.deepEqual([blank.kind, blank.include, blank.canInclude], ["other", false, false]);
  assert.match(blank.skip, /HSコード/);
  assert.equal(customsFor(blank, DEFAULT_SHOPIFY_SETTINGS).hsCode, "");
  const withHs = item(box({ code: "ETC-OP18", box_type: "other", name: "スリーブ", hs_code: "3926.90" }));
  assert.deepEqual([withHs.kind, withHs.include, customsFor(withHs, DEFAULT_SHOPIFY_SETTINGS).hsCode], ["other", true, "3926.90"]);
  assert.equal(withHs.weight, DEFAULT_SHOPIFY_SETTINGS.wOther);
  // BOX・カートンは今までどおりカードの 9504.40
  assert.equal(customsFor(item(box()), DEFAULT_SHOPIFY_SETTINGS).hsCode, "9504.40");
  assert.throws(() => box({ box_type: "other", hs_code: "39-26" }), /HSコード/);
});

test("海外の価格を決めたら上乗せせず、在庫の設定にも左右されない", () => {
  const settings = { markup: 20, keepBack: 1, maxQty: 1, minPrice: 999999 };
  assert.equal(item(psa(), settings).price, "60000");
  const fixed = item(box({ overseas_price: 9000 }), settings);
  assert.deepEqual([fixed.price, fixed.qty, fixed.include], ["9000", 12, true]);
});

test("税関用CSVは日本語版だけ原産国を入れる", () => {
  const { csv } = buildCustomsCsv([item(psa()), item(box({ language: "en" }))], DEFAULT_SHOPIFY_SETTINGS);
  const rows = parseCsvRows(csv).slice(1, 3).map((row) => row.slice(-2));
  assert.deepEqual(rows, [["JP", "9504.40"], ["", "9504.40"]]);
});

test("入力のまちがいを止める", () => {
  const ok = { ...base, kind: "psa", code: "PSA-1", name: "ナミ", cert_number: "12345678", grade: "10" };
  for (const change of [{ code: "PSA 1" }, { cert_number: "12A" }, { grade: "11" }, { quantity: 2 }, { price: 0 }, { images: ["http://a.jp/a.jpg"] }, { images: ["https://admin28.ocnk.net/admin/?go=image-manager"] }])
    assert.equal(specialProductSchema.safeParse({ ...ok, ...change }).success, false, JSON.stringify(change));
  assert.equal(specialProductSchema.safeParse(ok).success, true);
  // PSA で調べられなかったときは、日本語と英語の商品名を手で入れれば、カード名・グレードなしでも登録できる
  const manual = { ...ok, name: "", grade: "" };
  assert.equal(specialProductSchema.safeParse(manual).success, false);
  assert.equal(specialProductSchema.safeParse({ ...manual, title_ja: "【PSA10】ナミ" }).success, false);
  assert.equal(specialProductSchema.safeParse({ ...manual, title_ja: "【PSA10】ナミ", title_en: "NAMI PSA 10" }).success, true);
  assert.equal(specialProductSchema.safeParse({ ...base, kind: "box", code: "BOX-1", box_type: "box", name: "" }).success, false);
  assert.deepEqual(readImages("psa 1.jpg\n\n https://example.com/b.png \nhttps://admin28.ocnk.net/admin/"), [
    "https://torecabinks.ocnk.net/data/torecabinks/product/psa%201.jpg", "https://example.com/b.png", "https://admin28.ocnk.net/admin/",
  ]);
  assert.deepEqual(lookupNames("ワンピースカード", "psa", "OP09-119"), ["モンキー・D・ルフィ", "Monkey.D.Luffy"]);
  assert.equal(lookupNames("デジモンカードゲーム", "psa", "ST1-01"), null);
  assert.deepEqual(["op1", "OP-18", "ｓｔ０１", "プレコレ"].map(normalizeSetCode), ["OP-01", "OP-18", "ST-01", "プレコレ"]);
});

test("おちゃのこ用（任意）: カテゴリ・サブカテゴリ・写真の名前。PSA の写真の名前に鑑定番号を出さない", () => {
  const own = "https://ecimporvment-production.up.railway.app/api/psa-images/eeb5e16a43613e54051fa22da6dcf49f.jpg";
  const values = toOchanokoValues({ ...saved(psa({ images: [own, own.replace("eeb5", "aaaa")] })), id: "42" });
  assert.equal(values["型番/品番"], "PSA-12345678");
  assert.equal(values["カテゴリ"], "鑑定品");
  assert.equal(values["サブカテゴリ"], "新たなる皇帝 OP-09");
  assert.equal(values["商品名"], "【PSA10】モンキー・D・ルフィ【スーパーパラレル】【OP09-119】");
  assert.deepEqual([values["メイン写真"], values["サブ写真1"]], ["psa-42.jpg", "psa-42-2.jpg"]);
  assert.equal(values["在庫数"], 1);
  assert.equal(values["公開状態"], "表示");

  const sealed = toOchanokoValues(saved(box({ images: ["https://torecabinks.ocnk.net/data/torecabinks/product/op18%20box.jpg", "https://example.com/a.png"] })));
  assert.equal(sealed["カテゴリ"], "未開封品");
  assert.equal(sealed["サブカテゴリ"], "BOX");
  // もとからおちゃのこにある写真はそのファイル名。ほかは商品コードの名前で ZIP に入れる
  assert.deepEqual(ochanokoImageNames(saved(box({ images: ["https://torecabinks.ocnk.net/data/torecabinks/product/op18%20box.jpg", "https://example.com/a.png"] }))),
    [{ url: "https://torecabinks.ocnk.net/data/torecabinks/product/op18%20box.jpg", name: "op18 box.jpg", upload: false },
      { url: "https://example.com/a.png", name: "box-op18-2.jpg", upload: true }]);
  const file = toOchanokoValues(saved(box({ box_type: "file", code: "FILE-X" })));
  assert.deepEqual([file["カテゴリ"], file["サブカテゴリ"]], ["未開封品", "ファイル"]);
  // ファイルの説明の弾の名前は、サブカテゴリではなく弾から作る
  assert.match(String(file["説明"]), /神の支配<br \/>/);
  const carton = toOchanokoValues(saved(box({ box_type: "case", code: "CTN-OP18" })));
  assert.deepEqual([carton["カテゴリ"], carton["サブカテゴリ"]], ["未開封品", "カートン"]);
  // その他は1つずつ入れたカテゴリ・サブカテゴリ。入れていなければ登録できない
  const other = toOchanokoValues(saved(box({ box_type: "other", code: "ETC-X", ochanoko_category: "未開封品", ochanoko_subcategory: "その他" })));
  assert.deepEqual([other["カテゴリ"], other["サブカテゴリ"]], ["未開封品", "その他"]);
  assert.throws(() => box({ box_type: "other", code: "ETC-X", ochanoko_subcategory: "" }), /カテゴリとサブカテゴリ/);
  // 説明はおちゃのこの今のページと同じ形。PSA は弾と商品名を出し、鑑定番号は出さない。未開封品はどの種類も同じ文
  assert.match(String(sealed["説明"]), /<span class='product-attention-text bold'>OP18『神の支配』未開封BOX<\/span><br \/>の販売となります。/);
  assert.match(String(sealed["説明"]), /状態は<span class='product-attention-text font-red'>新品商品<\/span>/);
  assert.match(String(sealed["説明"]), /本商品はゆうパックのみの配送となります/);
  assert.doesNotMatch(String(sealed["説明"]), /[\r\n]/);
  assert.match(String(toOchanokoValues(saved(box({ box_type: "case", code: "CASE-OP18" })))["説明"]), /未開封カートン<\/span>/);
  assert.match(String(toOchanokoValues(saved(box({ name: "A&B<C>" })))["説明"]), /A&amp;B&lt;C&gt;/);
  const psaDescription = String(values["説明"]);
  assert.match(psaDescription, /店頭との併売商品/);
  assert.match(psaDescription, /新たなる皇帝<br \/>【PSA10】モンキー・D・ルフィ【スーパーパラレル】【OP09-119】<\/div>/);
  assert.match(psaDescription, /<span class='product-attention-text font-red'>PSA鑑定済み商品<\/span>/);
  assert.match(psaDescription, /15,000円以上購入でゆうパケット送料無料/);
  assert.doesNotMatch(psaDescription, /12345678|[\r\n]/);
  assert.match(String(toOchanokoValues(saved(psa({ card_number: "P-001" })))["説明"]), /<br \/><br \/>プロモ<br \/>/);
  // ファイルは今のファイルのページと同じ（弾・商品名、状態 A、ゆうパケット一律250円）
  const fileDescription = String(toOchanokoValues(saved(box({ box_type: "file", code: "FILE-X", name: "ファイル" })))["説明"]);
  assert.match(fileDescription, /神の支配<br \/>ファイル【OP-18】<\/div>/);
  assert.match(fileDescription, /状態は<span class='product-attention-text font-red'>A<\/span>/);
  assert.match(fileDescription, /一律250円.*10,000円以上購入で送料無料/);
  assert.match(String(toOchanokoValues(saved(box({ box_type: "other", code: "ETC-X" })))["説明"]), /ゆうパックのみ/);
  // 弾がわからなければゲームの名前
  assert.equal(ochanokoSubcategory({ kind: "box", game: "ポケモンカード", set_code: "", card_number: "" }), "ポケモンカード");
  assert.equal(ochanokoSubcategory({ kind: "psa", game: "ワンピースカード", set_code: "", card_number: "EB04-001" }).endsWith("EB-04"), true);
});

test("サブカテゴリ: 一覧にない新しい弾は、公式サイトの商品名から取った名前を使う。取れなければ弾のコード", async () => {
  const { setNameFromOfficialTitle } = await import("../lib/onepiece-sets");
  const { ochanokoSubcategory } = await import("../lib/special-products");
  assert.equal(setNameFromOfficialTitle("スタートデッキ 砂漠の王女と海賊たち【ST-37】"), "砂漠の王女と海賊たち");
  assert.equal(setNameFromOfficialTitle("ブースターパック 神の支配【OP-18】"), "神の支配");
  assert.equal(setNameFromOfficialTitle("スタートデッキEX ルフィ&エース【ST-30】"), "ルフィ&エース");
  assert.equal(setNameFromOfficialTitle("名前だけ"), null);
  const box = { kind: "box" as const, game: "ワンピースカード" as const, set_code: "OP-19", card_number: "" };
  assert.equal(ochanokoSubcategory(box, { OP19: "新しい弾" }), "新しい弾 OP-19");
  assert.equal(ochanokoSubcategory(box), "OP-19");
  assert.equal(ochanokoSubcategory({ ...box, kind: "psa" as const, set_code: "", card_number: "ST37-006" }, { ST37: "砂漠の王女と海賊たち" }), "砂漠の王女と海賊たち ST-37");
  assert.equal(ochanokoSubcategory({ ...box, set_code: "OP-18" }, { OP18: "公式の名前" }), "神の支配 OP-18");
});

test("消した商品の写真: CardFlow が持っている写真の ID だけ取り出す（外部の URL・形の違う URL は対象にしない）", () => {
  const a = "0123456789abcdef0123456789abcdef";
  const b = "fedcba9876543210fedcba9876543210";
  assert.deepEqual(ownImageIds([
    `https://cf.example/api/psa-images/${a}.jpg`,
    `https://cf.example/api/product-images/${b}.jpg`,
    `https://cf.example/api/product-images/${b}.jpg`,
    "https://www.onepiece-cardgame.com/images/x.jpg",
    "https://cf.example/api/psa-images/short.jpg",
  ]), { psa: [a], product: [b] });
});

test("スリーブ・デッキ販売・プレイマット: 部門・HSコード。おちゃのこのカテゴリ・説明は既存の商品と同じ", () => {
  const sleeve = box({ box_type: "sleeve", code: "SV10-118", name: "オフィシャルカードスリーブ 17", set_code: "", hs_code: "3926.90" });
  const playmat = box({ box_type: "playmat", code: "PM-18", name: "プレイマット", set_code: "" });
  const deck = box({ box_type: "deck", code: "deck056", name: "赤紫ルフィ", set_code: "" });
  assert.deepEqual([smaregiDepartment(sleeve), smaregiDepartment(playmat), smaregiDepartment(deck)], ["9", "9", "6"]);
  assert.deepEqual([notCards(sleeve), notCards(playmat), notCards(deck)], [true, true, false]);
  // 既存の商品がなければカテゴリは空（書き出せない）
  assert.deepEqual([sleeve, deck, playmat].map((value) => ochanokoPlace(value).category), ["", "", ""]);
  assert.equal(japaneseTitle(deck), "赤紫ルフィ");
  // 説明は同じ種類の既存の商品と同じ。既存の商品名は新しい商品名に置きかえる。既存がなければ空
  assert.equal(toOchanokoValues(saved(deck))["説明"], "");
  const existing = { deck: { name: "【デッキ】赤紫ルフィ deck055", description: "<div>【デッキ】赤紫ルフィ deck055<br />店で組んだデッキです</div>", category: "デッキ販売", subcategory: "ワンピース" } };
  const values = toOchanokoValues(saved(deck), {}, existing);
  assert.equal(values["説明"], "<div>赤紫ルフィ<br />店で組んだデッキです</div>");
  assert.deepEqual([values["カテゴリ"], values["サブカテゴリ"]], ["デッキ販売", "ワンピース"]);
  assert.equal(reuseDescription({ name: "", description: "<p>共通</p>" }, "A&B"), "<p>共通</p>");
  assert.equal(reuseDescription({ name: "旧", description: "旧と旧" }, "A&B"), "A&amp;BとA&amp;B");
});

test("スリーブ SV10・プレイマット PM・デッキ販売 deck の続き番号と、スリーブの商品名", () => {
  assert.equal(nextNumberedCode("sleeve", ["SV10-1", "SV10-117", "SV10-95-2", "SV10-P25", "SV70-E1", "sv10-9"]), "SV10-118");
  assert.equal(nextNumberedCode("playmat", ["PM-01", "PM-17", "NPM01-1"]), "PM-18");
  assert.equal(nextNumberedCode("deck", ["deck033", "deck055", "deck055-04", "DECK-OP18"]), "deck056");
  assert.equal(nextNumberedCode("playmat", []), "PM-01");
  // デッキ販売だけ小文字のまま、ほかは大文字にそろえる
  assert.equal(box({ box_type: "deck", code: "DECK056", set_code: "" }).code, "deck056");
  assert.equal(box({ box_type: "sleeve", code: "sv10-118", set_code: "" }).code, "SV10-118");
  assert.equal(suggestCode(box({ box_type: "sleeve", set_code: "OP-18" })), "");
  const sleeve = box({ box_type: "sleeve", code: "SV10-33", set_code: "", name: "オフィシャルカードスリーブ9 ユースタス・キッド", hs_code: "3926.90" });
  assert.equal(japaneseTitle(sleeve), "【10枚】オフィシャルカードスリーブ9 ユースタス・キッド【スリーブ】【33】");
  assert.equal(japaneseTitle({ ...sleeve, code: "SV10-P3" }), "【10枚】オフィシャルカードスリーブ9 ユースタス・キッド【スリーブ】【P3】");
});
