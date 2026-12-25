import { csvLine } from "./csv";
import { parseCsvRows } from "./legacy-csv";
import { ONEPIECE_NAMES } from "./onepiece-names";
import { DEFAULT_TRANSLATIONS } from "./shopify-translations";

// おちゃのこの商品CSVを、海外向け Shopify の商品CSVに変える。ブラウザの中だけで動く

const IMAGE_BASE = "https://torecabinks.ocnk.net/data/torecabinks/product/";

// Shopify 公式テンプレート（2026-12-12 確認）の列名。使う列だけを出す
export const SHOPIFY_HEADERS = [
  "Title", "URL handle", "Description", "Vendor", "Type", "Tags",
  "Published on online store", "Status", "SKU", "Option1 name", "Option1 value",
  "Price", "Inventory tracker", "Inventory quantity",
  "Continue selling when out of stock", "Weight value (grams)",
  "Weight unit for display", "Requires shipping", "Fulfillment service",
  "Product image URL", "Image position", "Image alt text",
] as const;

// 原産国と HS コードは商品CSVでは入らないので、「設定 → 税金と関税」で取り込む別のCSVにする（2026-12-12 確認）
export const CUSTOMS_HEADERS = [
  "Handle", "Title", "SKU", "Option1 Name", "Option1 Value",
  "Option2 Name", "Option2 Value", "Option3 Name", "Option3 Value", "COO", "HS Code",
] as const;

export const KINDS = { single: "シングル", box: "BOX", psa: "PSA", other: "その他" } as const;
export type Kind = keyof typeof KINDS;

export const TYPES: Record<Kind, string> = {
  single: "Single Card",
  box: "Sealed Product",
  psa: "Graded Card",
  other: "Other",
};

export const DEFAULT_SHOPIFY_SETTINGS = {
  // カテゴリにゲーム名がない CSV（「ブースターパック」など）のゲーム
  game: "ワンピースカード",
  // 価格は国内と同じ（日本円・上乗せなし）、在庫は admin から自動で連携するので、ここは画面で変えない（FIXED_SHOPIFY_SETTINGS）
  currency: "JPY",
  rate: 1,
  markup: 0,
  exTax: false,
  rounding: 1,
  minPrice: 0,
  maxQty: 0, // 0 は上限なし
  keepBack: 0,
  status: "draft",
  // 販売元。binx-global のスクリプト・手数料の商品と同じ書き方にそろえる（店に2つの名前で出ないように）
  vendor: "TorecaBinks",
  skipZero: true,
  // 価格がない（0円・空）商品も、0円で作る（admin の自動作成だけ。画面からは変えない）。
  // 在庫は admin が価格を入れてから送るので、0円のまま売れることはない
  zeroPrice: false,
  skipHidden: true,
  skipDamaged: false, // 傷あり（A-）も海外で売る
  wSingle: 20,
  wBox: 400,
  wPsa: 120,
  wOther: 100,
  // 税関の書類に使う。カードは遊戯用カードの番号で統一（2026-12-12 決定）
  hsCode: "9504.40",
  origin: "JP",
  // 国内サイトの状態表記（https://torecabinks.ocnk.net/page/1）に合わせる。今使っているのは A と A- だけ
  condA: "A (May have small scratches or whitening)",
  condAm: "A- (Several scratches or whitening)",
};
export type ShopifySettings = typeof DEFAULT_SHOPIFY_SETTINGS;

export type OchanokoRow = Record<string, string>;
// 商品ごとの手直し。pick（まとめて選ぶ・外す）以外は保存して、次に CSV を入れたときも使う
export type Edit = {
  ja?: string; // 手直ししたときの商品名。変わっていたら手直しを使わない
  title?: string;
  kind?: Kind;
  include?: boolean; // 自動の判定と違うときだけ入れる
  confirmed?: string[]; // 確認済みにした警告
  pick?: boolean;
};
export type ShopifyItem = {
  key: string;
  handle: string;
  code: string;
  ja: string;
  kind: Kind;
  title: string;
  price: string;
  yen: number | null;
  stock: number | null;
  qty: number;
  language: string;
  weight: number;
  tags: string;
  description: string;
  images: string[];
  warnings: string[];
  confirmed: string[];
  edit: Edit;
  missing: string[];
  skip: string;
  include: boolean;
  canInclude: boolean;
  hsCode?: string; // 商品ごとに決めた HS コード（未開封のファイル・その他）。なければ種類で決める
};

export const normalizeWord = (value: unknown) =>
  String(value ?? "").normalize("NFKC").replace(/‼/g, "!!").replace(/\s+/g, " ").trim();

export const hasJapanese = (value: string) => /[぀-ヿ㐀-鿿々〆]/.test(value);

export function decodeCsv(bytes: Uint8Array) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^﻿/, "");
  } catch {
    return new TextDecoder("shift_jis").decode(bytes);
  }
}

export function readOchanokoRows(text: string): OchanokoRow[] {
  if ((text.match(/"/g) || []).length % 2)
    throw new Error("CSVの「\"」が閉じていません。ファイルが途中で切れていないか確認してください");
  const [head = [], ...rows] = parseCsvRows(text.replace(/^﻿/, ""));
  const header = head.map((name) => name.trim());
  for (const need of ["商品名", "型番/品番", "販売価格", "在庫数"])
    if (!header.includes(need))
      throw new Error(`「${need}」の列がありません。おちゃのこの商品CSVを選んでください`);
  return rows
    .map((row) => {
      const product: OchanokoRow = {};
      // 同じ名前の列があるときは、最初の列を使う
      header.forEach((name, index) => {
        if (!(name in product)) product[name] = (row[index] ?? "").trim();
      });
      return product;
    })
    .filter((product) => product["商品名"]);
}

// 空欄など数として読めないものは null にして、0 と区別する
const toNumber = (value: string | undefined) => {
  const text = normalizeWord(value).replace(/[,円¥\\]/g, "");
  return /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : null;
};

// おちゃのこのカテゴリがゲーム名か、弾や商品の種類かを見分ける
const GAME_NAME = /ワンピース|ポケモン|ドラゴンボール|デジモン|遊戯王|ロルカナ|ハリー・ポッター|ハイキュー|Xross Stars|NARUTO/i;

const CARD_NUMBER = /\b(?:(?:OP|ST|EB|PRB|BT|EX|LM|RB)\d{1,2}|P)-\d{2,4}\b/i;
const COLORS = new Set(["赤", "青", "緑", "紫", "黒", "黄", "白"]);
// 2色のカードは「赤・緑」とも「赤緑」とも書く
const splitColors = (mark: string) => [...mark.replace(/・/g, "")];
const isColor = (mark: string) => splitColors(mark).length > 0 && splitColors(mark).every((part) => COLORS.has(part));

// 国内サイトの書き方: 【英語版】【中国版】【韓国版】【ASIA版】【Asia】【China 2nd ANNIVERSARY SET】
const LANGUAGES: [RegExp, string][] = [
  [/英語版|^English\b/i, "English"],
  [/中国語?版|^China\b/i, "Chinese"],
  [/韓国語?版/, "Korean"],
];
const LANGUAGE_MARK = /^(?:英語版|中国語?版|韓国語?版|ASIA版|Asia)$/i;
const ASIA_MARK = /^ASIA版?$/i;

// アジア版（【ASIA版】【Asia】）のカードは日本語で書かれている（2026-12-13 確認）。
// 日本語版と言い切れないときは空にして、人に確認してもらう
function cardLanguage(marks: string[], text: string) {
  const found = LANGUAGES.find(([pattern]) => marks.some((mark) => pattern.test(mark)));
  if (found) return found[1];
  if (marks.some((mark) => ASIA_MARK.test(mark))) return "Japanese";
  return /海外版/.test(text) ? "" : "Japanese";
}

export function parseProductName(raw: string) {
  let name = normalizeWord(raw);
  let condition = "";
  const damaged = /傷あり|状態(?!S|A(?![-ー−]))/.test(name);
  name = name.replace(
    /[\[〔【(]?状態\s*([SABC])\s*([-+ー−]?)[\]〕】)]?/i,
    (_, rank: string, sign: string) => {
      condition = rank.toUpperCase() + (sign ? (sign === "+" ? "+" : "-") : "");
      return " ";
    },
  );
  name = name.replace(/[【\[]傷あり特価[】\]]/g, " ");
  const grade = name.match(/PSA\s*(\d{1,2}(?:\.5)?)/i)?.[1] || "";
  const cardNumber = (name.match(CARD_NUMBER)?.[0] || "").toUpperCase();
  const marks: string[] = [];
  // 「【(天野)SP】」のようにかっこの中にかっこがあるときは、先に分ける
  name = name.replace(/【([^】]*)\(([^)】]*)\)([^】]*)】/g, "【$1$3】【$2】");
  const base = name.replace(/[【\[〔{(]([^】\]〕})]*)[】\]〕})]/g, (_, inner: string) => {
    marks.push(...inner.split(/[/／]/));
    return " ";
  });
  const clean = (text: string) =>
    normalizeWord(
      text
        .replace(/PSA\s*\d{1,2}(?:\.5)?/gi, " ")
        .replace(CARD_NUMBER, " ")
        .replace(/^[\s\-・]+|[\s\-・]+$/g, ""),
    );
  const kind: Kind = /PSA\s*\d/i.test(name)
    ? "psa"
    : cardNumber || /ドン(?:!!)?カード/.test(name)
      ? "single"
      : /BOX|ボックス|カートン|パック|デッキ|ブースター/i.test(name)
        ? "box"
        : "other";
  const words = marks.map(clean).filter(Boolean);
  return {
    base: clean(base),
    marks: words.filter((mark) => !LANGUAGE_MARK.test(mark)),
    language: cardLanguage(words, name),
    asia: words.some((mark) => ASIA_MARK.test(mark)),
    condition,
    damaged,
    grade,
    cardNumber,
    kind,
  };
}

function buildDictionary(registered: Record<string, string>) {
  const dictionary = new Map<string, string>();
  for (const [ja, en] of [...Object.entries(DEFAULT_TRANSLATIONS), ...Object.entries(registered)])
    if (en) dictionary.set(normalizeWord(ja), en);
  return dictionary;
}

function translate(value: string | undefined, dictionary: Map<string, string>, missing: Set<string>) {
  const text = normalizeWord(value);
  if (!text) return "";
  const found = dictionary.get(text);
  if (found) return found;
  if (!hasJapanese(text)) return text;
  // 丸ごとの訳がないときは、区切った全部に訳がある場合だけ使う
  const parts = text.split(/([ &/]+)/);
  if (parts.length > 1) {
    const translated = parts.map((part) => dictionary.get(part) ?? (hasJapanese(part) ? null : part));
    if (translated.every((part) => part !== null)) return normalizeWord(translated.join(""));
  }
  missing.add(text);
  return text;
}

// 記号・空白・長音・全角半角の違いを無視して名前を比べる
const nameKey = (value: string) => normalizeWord(value).toLowerCase().replace(/[^\p{L}\p{N}]|ー/gu, "");
let onePieceByName: Map<string, string> | undefined;

// 公式リストの英語名。型番はデジモンなどと重なるので、ワンピースの商品だけに使う。
// 型番のカードと名前が合わないときは、型番の英語名を使わずに知らせる
function officialOnePieceName(base: string, cardNumber: string): { name: string; warning: string; ja?: string } {
  const key = nameKey(base);
  const card = ONEPIECE_NAMES[cardNumber];
  if (card && key && nameKey(card[0]).includes(key)) return { name: card[1], warning: "", ja: card[0] };
  onePieceByName ??= new Map(Object.values(ONEPIECE_NAMES).map(([ja, en]) => [nameKey(ja), en]));
  const name = onePieceByName.get(key) || "";
  if (card) return { name, warning: `商品名と型番が合わない（公式の${cardNumber}は「${card[0]}」${card[1]}）` };
  return { name, warning: cardNumber ? `公式の英語リストに${cardNumber}がない（英語名を確認）` : "" };
}

/** 画面で変えない設定（前にブラウザに保存した値があっても使わない） */
export const FIXED_SHOPIFY_SETTINGS = ["currency", "rate", "markup", "exTax", "rounding", "minPrice", "maxQty", "keepBack", "zeroPrice"] as const;

export function convertPrice(yen: number, settings: ShopifySettings) {
  const base = settings.exTax ? yen / 1.1 : yen;
  const price = (base * (1 + settings.markup / 100)) / settings.rate;
  // 浮動小数の誤差で1段上がらないように、細かい桁を落としてから切り上げる
  const rounded = Math.ceil(Number((price / settings.rounding).toFixed(6))) * settings.rounding;
  return settings.currency === "JPY"
    ? String(Math.ceil(Number(rounded.toFixed(6))))
    : rounded.toFixed(2);
}

export function imageUrl(value: string) {
  if (/^https?:/i.test(value)) return value.replace(/^http:/i, "https:");
  return IMAGE_BASE + value.replace(/^\/+/, "").split("/").map(encodeURIComponent).join("/");
}

const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const slug = (value: string | undefined) =>
  normalizeWord(value).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function conditionLabel(condition: string, settings: ShopifySettings) {
  if (condition.startsWith("A")) return condition.endsWith("-") ? settings.condAm : settings.condA;
  return condition;
}

const productHandle = (row: OchanokoRow) =>
  [slug(row["型番/品番"]), slug(row["商品番号"])].filter(Boolean).join("-");

// 商品名が変わったら、違うカードかもしれないので前の手直しを使わない。「書き出さない」だけは残す。
// 型番か商品番号が変わったときは key が変わるので、前の手直しは当たらない
function currentEdit(saved: Edit | undefined, ja: string): { edit: Edit; warning: string } {
  if (!saved?.ja || saved.ja === normalizeWord(ja)) return { edit: saved || {}, warning: "" };
  const used = saved.title || saved.kind || saved.include || saved.confirmed?.length;
  return {
    edit: { include: saved.include === false ? false : undefined, pick: saved.pick },
    warning: used ? `商品名が変わったので、前の手直し・確認を使っていない（前: ${saved.title || saved.ja}）` : "",
  };
}

// 画面の操作を手直しに重ねる。書き出すかどうかは、自動の判定と同じなら覚えない
export function changeEdit(item: ShopifyItem, change: Pick<Edit, "title" | "kind" | "include" | "confirmed">): Edit {
  const next: Edit = { ...item.edit, ...change, ja: normalizeWord(item.ja) };
  if ("include" in change) {
    next.pick = undefined;
    if (change.include === !item.skip) next.include = undefined;
  }
  return next;
}

function convertRow(
  row: OchanokoRow,
  settings: ShopifySettings,
  dictionary: Map<string, string>,
  edits: Record<string, Edit>,
): ShopifyItem {
  const handle = productHandle(row);
  const key = handle || row["商品名"];
  const { edit, warning: changedWarning } = currentEdit(edits[key], row["商品名"]);
  const parsed = parseProductName(row["商品名"]);
  const missing = new Set<string>();
  const overseas = /海外版/.test(`${row["カテゴリ"]} ${row["サブカテゴリ"]}`);
  const language = overseas && !parsed.asia && parsed.language === "Japanese" ? "" : parsed.language;
  const version = parsed.asia && language === "Japanese" ? "Japanese Asia Version" : language;
  const code = row["型番/品番"];
  const kind = edit.kind || parsed.kind;
  const damaged = parsed.damaged || /dmg$/i.test(code);
  const condition = parsed.condition || (damaged ? "A-" : "A");

  const category = normalizeWord(row["カテゴリ"]);
  const gameJa = GAME_NAME.test(category) ? category : settings.game;
  const game = translate(gameJa, dictionary, missing);
  const official = /ワンピース/.test(gameJa)
    ? officialOnePieceName(parsed.base, parsed.cardNumber)
    : { name: "", warning: "" };
  // 「Mr.3(ギャルディーノ)」の別名は公式の英語名に入っているので、特徴として重ねない
  const isAlias = (mark: string) => hasJapanese(mark) && nameKey(official.ja || "").includes(nameKey(mark));
  const base = official.name || translate(parsed.base, dictionary, missing);
  const features = [
    ...new Set(parsed.marks.filter((mark) => !isColor(mark) && !isAlias(mark)).map((mark) => translate(mark, dictionary, missing))),
  ];
  const colors = parsed.marks
    .filter(isColor)
    .flatMap(splitColors)
    .map((color) => dictionary.get(color) || "");
  const automaticTitle = [
    kind === "single" && condition === "A-" ? "[Condition A-]" : "",
    kind === "psa" && parsed.grade ? `PSA ${parsed.grade}` : "",
    base,
    parsed.cardNumber,
    ...features,
    version && `- ${version}`,
    game,
  ].filter(Boolean).join(" ");
  const title = normalizeWord(edit.title || automaticTitle).slice(0, 255);

  const yen = toNumber(row["販売価格"]);
  const stock = toNumber(row["在庫数"]);
  // おちゃのこでは全商品に仮の「1」が入っているので、1以下は重さなしとして扱う
  const csvWeight = toNumber(row["重量別適用時の重さ"]);
  const defaultWeight = { single: settings.wSingle, box: settings.wBox, psa: settings.wPsa, other: settings.wOther }[kind];
  const weight = Math.round(csvWeight && csvWeight > 1 ? csvWeight : defaultWeight);
  const qty = Math.max(0, Math.floor(Math.min((stock ?? 0) - settings.keepBack, settings.maxQty || Infinity)));

  const photos = [row["メイン写真"] || row["メイン写真1"] || ""];
  for (let index = 1; index <= 49; index += 1) photos.push(row[`サブ写真${index}`] || "");
  const images = photos.filter(Boolean).map(imageUrl);

  const hasPrice = yen !== null && yen > 0;
  // 0円で作ってよいか（admin の自動作成）。マイナスなど、読めない価格は作らない
  const priceOk = hasPrice || (settings.zeroPrice && (yen === null || yen === 0));
  const warnings: string[] = changedWarning ? [changedWarning] : [];
  if (hasJapanese(title)) warnings.push("商品名に日本語が残っている");
  if (official.warning && !edit.title) warnings.push(official.warning);
  if (kind === "single" && !condition.startsWith("A")) warnings.push(`状態${condition}の英語の説明がない`);
  if (!language) warnings.push("カードの言語を確認して商品名に入れる");
  if (!images.length) warnings.push("写真なし");
  if (!hasPrice) warnings.push("価格なし");
  if (stock === null) warnings.push("在庫数が読めない（0として扱う）");
  if (!handle) warnings.push("型番も商品番号もない");
  if (kind === "other") warnings.push("種類を判定できない");
  if (kind === "psa") warnings.push("鑑定番号と現物の写真を確認");

  const isConfirmed = (warning: string) => Boolean(edit.confirmed?.includes(warning));

  const price = hasPrice ? convertPrice(yen, settings) : priceOk ? "0" : "";
  const publication = row["公開状態"] || "";
  let skip = "";
  if (!handle || !priceOk) skip = "必要な項目がない";
  else if (settings.skipZero && qty <= 0) skip = "海外に出す在庫がない";
  else if (settings.skipHidden && publication && !["公開", "表示"].includes(publication))
    skip = `おちゃのこで「${publication}」`;
  else if (settings.skipDamaged && damaged) skip = "傷あり";
  else if (settings.minPrice > 0 && Number(price) < settings.minPrice) skip = "最低価格より安い";

  const setCode = normalizeWord(row["サブカテゴリ"]).match(/\b(?:OP|ST|EB|PRB|BT|EX)-?\d{1,2}\b/i)?.[0] || "";
  // 店の左のメニューとトップの商品枠は、カテゴリ・グループ・新着・おすすめのタグで商品を集める
  const shelves = [GAME_NAME.test(category) ? "" : category, ...(row["グループ"] || "").split(/[\r\n]+/)]
    .map((word) => dictionary.get(normalizeWord(word)) || normalizeWord(word));
  if (row["新着商品"] === "1") shelves.push("New Arrival");
  if (row["おすすめ商品"] === "1") shelves.push("Recommended");
  const tags = [
    ...new Set(
      [game, TYPES[kind], version, setCode, parsed.cardNumber, ...features, ...shelves, ...colors]
        .filter((tag) => tag && !hasJapanese(tag))
        .map((tag) => tag.replace(/,/g, " ")),
    ),
  ].join(", ");

  const details: [string, string][] = [
    ["Item", title],
    ["Card number", parsed.cardNumber],
    ["Language", language],
    ["Grade", kind === "psa" && parsed.grade ? `PSA ${parsed.grade}` : ""],
    // 鑑定番号はお客さんに見せない（写真の番号もぼかしている）
    ["Condition", kind === "single" ? conditionLabel(condition, settings) : kind === "box" ? row["英語の状態"] : ""],
  ];
  const description =
    `<ul>${details
      .filter(([, value]) => value)
      .map(([name, value]) => `<li><strong>${name}:</strong> ${escapeHtml(value)}</li>`)
      .join("")}</ul>` +
    "<p>Ships from Japan with tracking. Import duties and taxes are the responsibility of the buyer.</p>";

  return {
    key, handle, code, language, ja: row["商品名"], kind, title, price, yen, stock, qty, weight, tags,
    description, images, edit, missing: [...missing], skip,
    warnings: warnings.filter((warning) => !isConfirmed(warning)),
    confirmed: warnings.filter(isConfirmed),
    include: Boolean(handle) && priceOk && (edit.pick ?? edit.include ?? !skip),
    canInclude: Boolean(handle) && priceOk,
  };
}

export function convertToShopify(
  rows: OchanokoRow[],
  settings: ShopifySettings,
  registered: Record<string, string> = {},
  edits: Record<string, Edit> = {},
) {
  const dictionary = buildDictionary(registered);
  const seen = new Set<string>();
  return rows.map((row) => {
    const item = convertRow(row, settings, dictionary, edits);
    if (item.handle && seen.has(item.handle))
      return { ...item, include: false, canInclude: false, skip: "同じ商品がCSVに2回ある" };
    seen.add(item.handle);
    return item;
  });
}

export function buildShopifyCsv(items: ShopifyItem[], settings: ShopifySettings) {
  type Cells = Partial<Record<(typeof SHOPIFY_HEADERS)[number], string | number>>;
  const line = (cells: Cells) => csvLine(SHOPIFY_HEADERS.map((name) => cells[name] ?? ""));
  const lines = [csvLine([...SHOPIFY_HEADERS])];
  for (const item of items) {
    if (!item.include || !item.canInclude) continue;
    const alt = item.title.slice(0, 125);
    lines.push(
      line({
        Title: item.title,
        "URL handle": item.handle,
        Description: item.description,
        Vendor: settings.vendor,
        Type: TYPES[item.kind],
        Tags: item.tags,
        "Published on online store": "true",
        Status: settings.status,
        SKU: item.code,
        "Option1 name": "Title",
        "Option1 value": "Default Title",
        Price: item.price,
        "Inventory tracker": "shopify",
        "Inventory quantity": item.qty,
        "Continue selling when out of stock": "deny",
        "Weight value (grams)": item.weight,
        "Weight unit for display": "g",
        "Requires shipping": "true",
        "Fulfillment service": "manual",
        ...(item.images[0]
          ? { "Product image URL": item.images[0], "Image position": 1, "Image alt text": alt }
          : {}),
      }),
    );
    // 2枚目以降の写真は、同じ URL handle の行として続ける
    item.images.slice(1).forEach((url, index) =>
      lines.push(
        line({ "URL handle": item.handle, "Product image URL": url, "Image position": index + 2, "Image alt text": alt }),
      ),
    );
  }
  return lines.join("\n") + "\n";
}

/** HSコードとして読めれば、数字6桁以上を「9504.40」の形にそろえて返す。読めなければ null */
export function normalizeHsCode(value: string) {
  const digits = normalizeWord(value).replace(/[.\s-]/g, "");
  if (!digits) return "";
  return /^\d{6,13}$/.test(digits) ? digits.replace(/^(\d{4})(\d{2})(\d*)$/, (_, head, sub, rest) => `${head}.${sub}${rest && `.${rest}`}`) : null;
}

/** 税関の項目（HSコード・原産国）。カード以外（スリーブなど）は番号が違い、日本語版以外は作られた国が違うことがあるので空 */
export function customsFor(item: Pick<ShopifyItem, "kind" | "language" | "hsCode">, settings: ShopifySettings) {
  return {
    hsCode: item.hsCode ?? (item.kind === "other" ? "" : settings.hsCode),
    origin: item.kind !== "other" && item.language === "Japanese" ? settings.origin : "",
  };
}

/** 画面から送られた設定を、型が合う項目だけ初期値に重ねる（在庫・価格の決まりは変えさせない） */
/**
 * 「Shopifyに登録」（直接登録）の設定: admin の自動作成と同じく、0円・在庫0の商品も作る（2026-12-26 ユーザー指摘）。
 * 登録するときの在庫は 0 にし（/api/shopify/register）、価格と在庫は admin の「Shopify 連携」が入れるので、0円で売れることはない。
 * CSV の書き出しは今までどおり（CSV は在庫も入るので、0円を出さない）
 */
export function registerSettings(settings: ShopifySettings): ShopifySettings {
  return { ...settings, skipZero: false, zeroPrice: true };
}

export function pickShopifySettings(raw: unknown): ShopifySettings {
  const settings = { ...DEFAULT_SHOPIFY_SETTINGS };
  if (!raw || typeof raw !== "object") return settings;
  for (const key of Object.keys(settings) as (keyof ShopifySettings)[]) {
    const value = (raw as Record<string, unknown>)[key];
    if (typeof value === typeof settings[key] && !(FIXED_SHOPIFY_SETTINGS as readonly string[]).includes(key))
      Object.assign(settings, { [key]: value });
  }
  // 前に保存した設定の「Torecabinks」も、店の名前の書き方にそろえる
  if (settings.vendor.trim().toLowerCase() === "torecabinks") settings.vendor = "TorecaBinks";
  return settings;
}

/** 書き出す商品の税関用CSV。決められない項目は空にして、件数を返す */
export function buildCustomsCsv(items: ShopifyItem[], settings: ShopifySettings) {
  const missing = { hsCode: 0, origin: 0 };
  const lines = [csvLine([...CUSTOMS_HEADERS])];
  for (const item of items) {
    if (!item.include || !item.canInclude) continue;
    const { hsCode, origin } = customsFor(item, settings);
    if (!hsCode) missing.hsCode += 1;
    if (!origin) missing.origin += 1;
    if (hsCode || origin)
      lines.push(csvLine([item.handle, item.title, item.code, "Title", "Default Title", "", "", "", "", origin, hsCode]));
  }
  return { csv: lines.join("\n") + "\n", missing, count: lines.length - 1 };
}

export function missingWords(items: ShopifyItem[]) {
  const counts = new Map<string, number>();
  for (const item of items)
    if (item.include) for (const word of item.missing) counts.set(word, (counts.get(word) || 0) + 1);
  return [...counts].sort((left, right) => right[1] - left[1]);
}

export function parseTranslationCsv(text: string) {
  const [header = [], ...rows] = parseCsvRows(text.replace(/^﻿/, ""));
  if (header[0]?.trim() !== "日本語" || header[1]?.trim() !== "英語")
    throw new Error("1行目が「日本語,英語」のCSVを選んでください");
  const words: Record<string, string> = {};
  for (const [ja, en] of rows)
    if (ja?.trim() && en?.trim()) words[normalizeWord(ja)] = en.trim();
  return words;
}

export const buildTranslationCsv = (registered: Record<string, string>, missing: string[]) =>
  "﻿" +
  [["日本語", "英語"], ...Object.entries(registered), ...missing.map((word) => [word, ""])]
    .map(csvLine)
    .join("\r\n") +
  "\r\n";
