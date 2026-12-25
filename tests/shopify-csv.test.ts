import test from "node:test";
import assert from "node:assert/strict";
import iconv from "iconv-lite";
import { parseCsvRows } from "../lib/legacy-csv";
import { ONEPIECE_NAMES } from "../lib/onepiece-names";
import {
  buildCustomsCsv, buildShopifyCsv, buildTranslationCsv, changeEdit, convertPrice, convertToShopify, decodeCsv,
  DEFAULT_SHOPIFY_SETTINGS as DEFAULTS, missingWords, normalizeHsCode, parseProductName, parseTranslationCsv,
  readOchanokoRows, SHOPIFY_HEADERS, type Edit, type ShopifySettings,
  pickShopifySettings,
} from "../lib/shopify-csv";

const HEADER = "商品番号,商品名,カテゴリ,サブカテゴリ,型番/品番,販売価格,在庫数,公開状態,メイン写真,サブ写真1";
const run = (lines: string[], settings: Partial<ShopifySettings> = {}, words = {}, edits: Record<string, Edit> = {}) =>
  convertToShopify(readOchanokoRows([HEADER, ...lines].join("\r\n")), { ...DEFAULTS, ...settings }, words, edits);

test("シングルを英語の商品にする", () => {
  const [item] = run(["155,シャンクス 【SEC】【緑】【OP17-022】,ワンピースカード,OP-17,OP17022-01,980,3,表示,a b.jpg,OP/b.jpg"]);
  assert.equal(item.title, "Shanks OP17-022 SEC - Japanese One Piece Card Game");
  assert.equal(item.handle, "op17022-01-155");
  assert.deepEqual([item.kind, item.price, item.qty, item.include], ["single", "980", 3, true]);
  assert.deepEqual(item.images, [
    "https://torecabinks.ocnk.net/data/torecabinks/product/a%20b.jpg",
    "https://torecabinks.ocnk.net/data/torecabinks/product/OP/b.jpg",
  ]);
  assert.match(item.tags, /Green/);
  assert.deepEqual(item.warnings, []);
});

test("商品名から番号・状態・特徴・種類を読み取る", () => {
  const parsed = parseProductName("〔状態A-〕モンキー・D・ルフィ(パラレル/漫画絵)【SEC】{OP10-118}");
  assert.deepEqual(
    [parsed.base, parsed.cardNumber, parsed.condition, parsed.damaged, parsed.marks],
    ["モンキー・D・ルフィ", "OP10-118", "A-", true, ["パラレル", "漫画絵", "SEC"]],
  );
  assert.equal(parseProductName("[状態A] ナミ 【OP01-016】").damaged, false);
  assert.equal(parseProductName("ブースターパック 【OP-06】 BOX").kind, "box");
  assert.equal(parseProductName("スリーブ").kind, "other");
});

test("ワンピースは型番から公式の英語名を使う", () => {
  const convert = (name: string, category = "ワンピースカード", words = {}) =>
    run([`1,${name},${category},,A,100,5,表示,a.jpg,`], {}, words)[0];
  const event = convert("ゴムゴムの火拳銃 【R】【OP01-026】");
  assert.equal(event.title, "Gum-Gum Fire-Fist Pistol Red Hawk OP01-026 R - Japanese One Piece Card Game");
  assert.deepEqual([event.missing, event.warnings], [[], []]);
  // 記号や全角の違い、略した名前でも公式名になる。登録した訳より公式名を優先する
  assert.match(convert("ラディカルビーム!! 【OP01-029】").title, /^Radical Beam!! /);
  assert.match(convert("モンキー・Ｄ・ルフィ【OP05-119】").title, /^Monkey\.D\.Luffy OP05-119/);
  assert.match(convert("ルフィ【OP05-119】").title, /^Monkey\.D\.Luffy OP05-119/);
  assert.match(convert("カルー【OP18-001】", undefined, { カルー: "Carue" }).title, /^Karoo /);
  // 2色の続け書きは色として、かっこの別名は名前の一部として扱う
  const leader = convert("トラファルガー・ロー 【リーダーパラレル】【赤緑】【OP01-002】");
  assert.equal(leader.title, "Trafalgar Law OP01-002 Leader Parallel - Japanese One Piece Card Game");
  assert.match(leader.tags, /Red, Green/);
  const [code, [ja, en]] = Object.entries(ONEPIECE_NAMES).find(([, [name]]) => name === "Mr.3(ギャルディーノ)")!;
  const alias = convert(`${ja}【${code}】`);
  assert.ok(alias.title.startsWith(`${en} ${code} - `));
  assert.deepEqual(alias.missing, []);
  // 型番が違うカードのものなら、名前のほうの英語名にして知らせる
  const wrong = convert("ナミ【OP18-001】");
  assert.match(wrong.title, /^Nami /);
  assert.ok(wrong.warnings.some((warning) => warning.includes("Karoo")));
  assert.ok(convert("ナミ【OP99-001】").warnings.some((warning) => warning.includes("公式の英語リスト")));
  // 同じ形の型番を使う他のゲームには使わない
  const digimon = convert("アグモン【P-001】", "デジモンカードゲーム");
  assert.doesNotMatch(digimon.title, /Luffy/);
  assert.deepEqual(digimon.missing, ["アグモン"]);
});

test("カテゴリにゲーム名がないCSVは設定のゲームとして扱う", () => {
  const convert = (name: string, category: string, settings = {}) =>
    run([`1,${name},${category},,A,100,5,表示,a.jpg,`], settings)[0];
  const card = convert("デリンジャー 【UC】【紫】【OP14-067】", "ブースターパック");
  assert.equal(card.title, "Dellinger OP14-067 UC - Japanese One Piece Card Game");
  assert.deepEqual(card.warnings, []);
  // カテゴリにゲーム名があれば、設定より優先する
  assert.match(convert("ルフィ", "デジモンカードゲーム").title, /Digimon Card Game$/);
  assert.match(convert("ルフィ", "ブースターパック", { game: "デジモンカードゲーム" }).title, /Digimon Card Game$/);
  const don = convert("ナミ【ドンカード】【金】", "プレミアムブースター");
  assert.deepEqual([don.kind, don.title], ["single", "Nami DON!! Card Gold - Japanese One Piece Card Game"]);
});

test("カテゴリ・グループ・新着・おすすめをタグにする", () => {
  const csv = "商品名,カテゴリ,サブカテゴリ,グループ,型番/品番,販売価格,在庫数,新着商品,おすすめ商品\n" +
    "ナミ【SR】【OP01-016】,ブースターパック,神の支配 OP-18,\"SR\r\n★SALE★SEC以下\",A,100,5,1,1\n" +
    "ウタ【P-001】,大会(イベント)プロモ,交流会,★SALE★,B,100,5,,";
  const [nami, uta] = convertToShopify(readOchanokoRows(csv), DEFAULTS).map((item) => item.tags.split(", "));
  for (const tag of ["OP-18", "Booster Pack", "SR", "Sale SEC and Below", "New Arrival", "Recommended"]) assert.ok(nami.includes(tag), tag);
  assert.ok(uta.includes("Event Promo") && uta.includes("Sale") && !uta.includes("New Arrival"));
});

test("状態A-の商品は、商品名でもわかるようにする", () => {
  const [item] = run(["1,【傷あり特価】[状態A-]ナミ【OP01-016】,ワンピースカード,,Admg,100,5,表示,a.jpg,"]);
  assert.equal(item.title, "[Condition A-] Nami OP01-016 - Japanese One Piece Card Game");
});

test("おちゃのこの仮の重さ「1」は使わない", () => {
  const weight = (value: string) => convertToShopify(
    readOchanokoRows(`商品名,型番/品番,販売価格,在庫数,重量別適用時の重さ\nナミ【OP01-016】,A,100,5,${value}`), DEFAULTS)[0].weight;
  assert.deepEqual(["", "1", "35"].map(weight), [DEFAULTS.wSingle, DEFAULTS.wSingle, 35]);
});

test("状態の説明は国内サイトの基準に合わせる", () => {
  const condition = (name: string) => run([`1,${name} 【OP01-016】,ワンピースカード,,A,100,5,表示,a.jpg,`])[0].description.match(/Condition:<\/strong> ([^<]+)/)?.[1];
  assert.equal(condition("ナミ"), DEFAULTS.condA);
  assert.equal(condition("[状態A-] ナミ"), DEFAULTS.condAm);
  assert.doesNotMatch(DEFAULTS.condA, /mint/i);
});

test("海外版を日本語版と書かない", () => {
  const convert = (name: string, sub = "") => run([`1,${name},ワンピースカード,${sub},A,100,5,表示,a.jpg,`])[0];
  for (const [name, language] of [
    ["サボ 【英語版】【赤】【OP05-007】", "English"],
    ["バギー 【パラレル】【English 2nd ANNIVERSARY SET】【青】【OP09-051】", "English"],
    ["コアラ【中国版】【3rd ANNIVERSARY SET】【赤】【P-069】", "Chinese"],
    ["ナミ【パラレル】【China 3rd ANNIVERSARY SET】【青】【OP11-054】", "Chinese"],
    ["ナミ【韓国版】【OP01-016】", "Korean"],
    ["ナミ 【SR】【OP01-016】", "Japanese"],
  ]) {
    const item = convert(name);
    assert.match(item.title, new RegExp(`- ${language} `));
    assert.match(item.description, new RegExp(`Language:</strong> ${language}<`));
    assert.equal(/Japanese/.test(item.title + item.tags + item.description), language === "Japanese");
    assert.ok(!item.missing.some((word) => word.endsWith("版")));
  }
  const asia = convert("たしぎ 【パラレル】【Asia】【黒】【OP02-105】");
  assert.match(asia.title, /- Japanese Asia Version /);
  for (const item of [asia, convert("ペローナ 【ASIA版】【黒】【OP15-090】", "海外版")]) {
    assert.match(item.description, /Language:<\/strong> Japanese</);
    assert.ok(!item.warnings.some((warning) => warning.includes("言語")));
  }
  const overseas = convert("ナミ【OP01-016】", "海外版");
  assert.doesNotMatch(overseas.title + overseas.tags + overseas.description, /Japanese|Language:/);
  assert.ok(overseas.warnings.some((warning) => warning.includes("言語")));
});

test("かっこの中にかっこがある特徴も読める", () => {
  const convert = (name: string) => run([`9,${name},ワンピースカード,,X-1,300,2,表示,a.jpg,`])[0];
  assert.equal(convert("ロキ 【(天野)SP】【黒】【OP17-119】").title, "Loki OP17-119 SP Yoshitaka Amano Art - Japanese One Piece Card Game");
  assert.equal(convert("カイドウ 【パラレル(バキ)】【紫】【OP17-062】").title, "Kaido OP17-062 Parallel Baki - Japanese One Piece Card Game");
});

test("PSAの等級が商品名に入る", () => {
  const [item] = run(["9,【PSA10】ナミ 【SR】【OP01-016】,ワンピースカード,,X-1,30000,2,表示,a.jpg,"]);
  assert.equal(item.title, "PSA 10 Nami OP01-016 SR - Japanese One Piece Card Game");
  assert.equal(item.weight, DEFAULTS.wPsa);
});

test("在庫は、初期設定ではおちゃのこと同じ数にする", () => {
  const line = (stock: string) => `${stock},ナミ 【OP01-016】,ワンピースカード,,N,100,${stock},表示,a.jpg,`;
  assert.deepEqual(run([line("0"), line("1"), line("20")]).map((item) => [item.qty, item.include]), [[0, false], [1, true], [20, true]]);
});

test("在庫は国内に残す枚数を引き、上限で止める", () => {
  const line = (stock: string) => `${stock || "x"},ナミ 【OP01-016】,ワンピースカード,,N,100,${stock},表示,a.jpg,`;
  assert.deepEqual(
    run([line("1"), line("2"), line("9"), line("")], { maxQty: 3, keepBack: 1 }).map((item) => [item.qty, item.include]),
    [[0, false], [1, true], [3, true], [0, false]],
  );
});

test("準備中・価格なし・重複は書き出さず、傷ありは設定で選べる", () => {
  const lines = [
    "1,ナミ 【OP01-016】,ワンピースカード,,A,100,5,準備中,a.jpg,",
    "2,ナミ 【OP01-016】,ワンピースカード,,B,,5,表示,a.jpg,",
    "3,【傷あり特価】[状態A-] ナミ 【OP01-016】,ワンピースカード,,Cdmg,100,5,表示,a.jpg,",
    "4,ナミ 【OP01-016】,ワンピースカード,,D,100,5,公開,a.jpg,",
    "4,ナミ 【OP01-016】,ワンピースカード,,D,100,5,公開,a.jpg,",
  ];
  const items = run(lines);
  assert.deepEqual(items.map((item) => item.include), [false, false, true, true, false]);
  assert.equal(items[1].canInclude, false);
  assert.equal(run(lines, { skipDamaged: true })[2].skip, "傷あり");
});

test("価格を換算して切り上げる", () => {
  assert.equal(convertPrice(1100, { ...DEFAULTS, exTax: true }), "1000");
  assert.equal(convertPrice(1001, DEFAULTS), "1001"); // 国内と同じ価格のまま
  assert.equal(convertPrice(1001, { ...DEFAULTS, rounding: 10 }), "1010");
  assert.equal(convertPrice(1500, { ...DEFAULTS, currency: "EUR", rate: 150, markup: 10, rounding: 0.5 }), "11.00");
});

test("訳せない言葉を知らせ、登録した訳で直る", () => {
  const lines = ["1,謎の人 【SR】【青・黄】【OP01-099】,ワンピースカード,,A,100,5,表示,a.jpg,"];
  const before = run(lines);
  assert.deepEqual(missingWords(before), [["謎の人", 1]]);
  const words = parseTranslationCsv(buildTranslationCsv({}, ["謎の人"]).replace("謎の人,", "謎の人,Mystery"));
  const [after] = run(lines, {}, words);
  assert.equal(after.title, "Mystery OP01-099 SR - Japanese One Piece Card Game");
  assert.match(after.tags, /Blue, Yellow/);
});

test("画面で直した内容を優先する", () => {
  const [item] = run(["1,ナミ 【OP01-016】,ワンピースカード,,A,100,1,表示,a.jpg,"], {}, {}, { "a-1": { title: "My Nami", include: true, kind: "psa" } });
  assert.deepEqual([item.title, item.include, item.kind], ["My Nami", true, "psa"]);
});

test("手直しと確認済みを次の変換でも使い、商品名が変わったら使わない", () => {
  const line = (name: string, photo = "a.jpg", stock = 5) => [`1,${name},ワンピースカード,,A,100,${stock},表示,${photo},`];
  const name = "謎の人 【P-038】";
  const [first] = run(line(name));
  assert.ok(first.warnings.some((warning) => warning.includes("公式の英語リスト")));

  // 確認済みにした警告は次から出ない。あとから増えた警告は出る
  const confirmed = { "a-1": changeEdit(first, { confirmed: first.warnings }) };
  const [again] = run(line(name), {}, {}, confirmed);
  assert.deepEqual([again.warnings, again.confirmed], [[], first.warnings]);
  assert.deepEqual(run(line(name, ""), {}, {}, confirmed)[0].warnings, ["写真なし"]);

  // 続けて直しても、前に直した内容が残る
  const titled = { "a-1": changeEdit(again, { title: "Mystery P-038" }) };
  const [kept] = run(line(name), {}, {}, titled);
  assert.deepEqual([kept.title, kept.warnings], ["Mystery P-038", []]);

  // 商品名が変わったら、違うカードかもしれないので確認に戻す。確かめ直せばまた消える
  const [renamed] = run(line("ナミ 【OP01-016】"), {}, {}, titled);
  assert.match(renamed.title, /^Nami OP01-016/);
  assert.match(renamed.warnings.join(), /商品名が変わった.*Mystery P-038/);
  const recheck = { "a-1": changeEdit(renamed, { confirmed: renamed.warnings }) };
  assert.deepEqual(run(line("ナミ 【OP01-016】"), {}, {}, recheck)[0].warnings, []);
});

test("書き出さない商品を覚え、まとめて外した分は覚えない", () => {
  const line = (name = "ナミ 【OP01-016】", stock = 5) => [`1,${name},ワンピースカード,,A,100,${stock},表示,a.jpg,`];
  const [item] = run(line());
  const off = changeEdit(item, { include: false });
  assert.equal(run(line(), {}, {}, { "a-1": off })[0].include, false);
  assert.equal(run(line("ナミ 【SR】【OP01-016】"), {}, {}, { "a-1": off })[0].include, false);
  // 自動の判定と同じに戻したら覚えない。在庫が切れれば自動で外れる
  const on = changeEdit(run(line(), {}, {}, { "a-1": off })[0], { include: true });
  assert.equal(on.include, undefined);
  assert.equal(run(line(undefined, 0), {}, {}, { "a-1": on })[0].include, false);
  // 「全部外す」のあとで1つだけ選ぶ
  const [bulk] = run(line(), {}, {}, { "a-1": { pick: false } });
  assert.equal(bulk.include, false);
  const one = changeEdit(bulk, { include: true });
  assert.deepEqual([one.pick, run(line(), {}, {}, { "a-1": one })[0].include], [undefined, true]);
});

test("ShopifyのCSVは列数がそろい、2枚目の写真は次の行に入る", () => {
  const items = run([
    '1,"ナミ, <b>""SP""</b> 【OP01-016】",ワンピースカード,,A,100,5,表示,a.jpg,b.jpg',
    "2,ナミ 【OP01-016】,ワンピースカード,,B,100,0,表示,a.jpg,",
  ]);
  const csv = buildShopifyCsv(items, DEFAULTS);
  const rows = parseCsvRows(csv);
  const column = (name: (typeof SHOPIFY_HEADERS)[number]) => SHOPIFY_HEADERS.indexOf(name);
  assert.ok(!csv.includes("\r") && !csv.startsWith("﻿"));
  assert.equal(rows.length, 3);
  assert.ok(rows.every((row) => row.length === SHOPIFY_HEADERS.length));
  assert.equal(rows[1][column("Status")], "draft");
  assert.deepEqual([rows[2][0], rows[2][column("Image position")]], ["", "2"]);
  assert.ok(!rows[1][column("Description")].includes("<b>"));
});

test("税関用のCSVに原産国とHSコードを入れる", () => {
  const settings = { ...DEFAULTS, hsCode: "1234.56" };
  const items = run([
    "1,ナミ 【OP01-016】,ワンピースカード,,A,100,5,表示,a.jpg,",
    "2,ナミ 【英語版】【OP01-016】,ワンピースカード,,B,100,5,表示,a.jpg,",
    "3,オフィシャルスリーブ,ワンピースカード,,C,100,5,表示,a.jpg,",
    "4,ナミ 【OP01-016】,ワンピースカード,,D,100,0,表示,a.jpg,",
  ]);
  const { csv, missing, count } = buildCustomsCsv(items, settings);
  const [header, ...rows] = parseCsvRows(csv);
  const pick = (row: string[]) => ["Handle", "Option1 Value", "COO", "HS Code"].map((name) => row[header.indexOf(name)]);
  // 日本語版以外の原産国、カード以外の番号は決めつけない。書き出さない商品は入れない
  assert.deepEqual(rows.map(pick), [["a-1", "Default Title", "JP", "1234.56"], ["b-2", "Default Title", "", "1234.56"]]);
  assert.deepEqual([missing, count], [{ hsCode: 1, origin: 2 }, 2]);
  assert.deepEqual(
    ["123456", "1234.56", " 1234.56.789 ", "", "1234", "カード"].map(normalizeHsCode),
    ["1234.56", "1234.56", "1234.56.789", "", null, null],
  );
});

test("CP932とUTF-8を読み、違うCSVや途中で切れたCSVは断る", () => {
  assert.equal(decodeCsv(iconv.encode("商品名〜①", "cp932")), iconv.decode(iconv.encode("商品名〜①", "cp932"), "cp932"));
  assert.equal(decodeCsv(Buffer.from("﻿商品名")), "商品名");
  assert.throws(() => readOchanokoRows("a,b\n1,2"), /商品名/);
  assert.throws(() => readOchanokoRows('商品名,型番/品番\n"ナミ'), /閉じていません/);
});

test("画面からの変換では、0円の商品は今までどおり出さない（0円で作るのは admin の自動作成だけ）", () => {
  const csv = "商品番号,商品名,カテゴリ,サブカテゴリ,型番/品番,販売価格,在庫数,公開状態\r\n1,ルフィ 【L】【ST37-001】,ワンピースカード,ST-37,ST37001-01,0,3,表示";
  const settings = pickShopifySettings({ zeroPrice: true });
  assert.equal(settings.zeroPrice, false);
  const [item] = convertToShopify(readOchanokoRows(csv), settings, {}, {});
  assert.equal(item.canInclude, false);
});

test("「Shopifyに登録」の設定: 0円・在庫0も作る。CSV の設定（画面の設定）は変えない", async () => {
  const { registerSettings, DEFAULT_SHOPIFY_SETTINGS } = await import("../lib/shopify-csv");
  const settings = { ...DEFAULT_SHOPIFY_SETTINGS };
  const register = registerSettings(settings);
  assert.equal(register.skipZero, false);
  assert.equal(register.zeroPrice, true);
  assert.equal(settings.skipZero, true);
  assert.equal(settings.zeroPrice, false);
  assert.equal(register.status, settings.status);
});
