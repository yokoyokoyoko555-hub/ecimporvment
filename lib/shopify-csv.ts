import { csvLine } from "./csv";
import { parseCsvRows } from "./legacy-csv";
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

export const KINDS = { single: "シングル", box: "BOX", psa: "PSA", other: "その他" } as const;
export type Kind = keyof typeof KINDS;

const TYPES: Record<Kind, string> = {
  single: "Single Card",
  box: "Sealed Product",
  psa: "Graded Card",
  other: "Other",
};

export const DEFAULT_SHOPIFY_SETTINGS = {
  currency: "JPY",
  rate: 1,
  markup: 0,
  exTax: false,
  rounding: 10,
  minPrice: 0,
  maxQty: 1,
  keepBack: 1,
  status: "draft",
  vendor: "Torecabinks",
  skipZero: true,
  skipHidden: true,
  skipDamaged: true,
  wSingle: 20,
  wBox: 400,
  wPsa: 120,
  wOther: 100,
  condA: "A (Near Mint)",
  condAm: "A- (Minor wear)",
  condB: "B (Visible wear)",
  condC: "C (Heavy wear)",
};
export type ShopifySettings = typeof DEFAULT_SHOPIFY_SETTINGS;

export type OchanokoRow = Record<string, string>;
export type Edit = { title?: string; kind?: Kind; include?: boolean };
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
  weight: number;
  tags: string;
  description: string;
  images: string[];
  warnings: string[];
  missing: string[];
  skip: string;
  include: boolean;
  canInclude: boolean;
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

const CARD_NUMBER = /\b(?:(?:OP|ST|EB|PRB|BT|EX|LM|RB)\d{1,2}|P)-\d{2,4}\b/i;
const COLORS = new Set(["赤", "青", "緑", "紫", "黒", "黄", "白"]);
const isColor = (mark: string) => mark.split("・").every((part) => COLORS.has(part));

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
    : cardNumber
      ? "single"
      : /BOX|ボックス|カートン|パック|デッキ|ブースター/i.test(name)
        ? "box"
        : "other";
  return {
    base: clean(base),
    marks: marks.map(clean).filter(Boolean),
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
  if (condition.startsWith("B")) return settings.condB;
  if (condition.startsWith("C")) return settings.condC;
  return condition;
}

const productHandle = (row: OchanokoRow) =>
  [slug(row["型番/品番"]), slug(row["商品番号"])].filter(Boolean).join("-");

function convertRow(
  row: OchanokoRow,
  settings: ShopifySettings,
  dictionary: Map<string, string>,
  edits: Record<string, Edit>,
): ShopifyItem {
  const handle = productHandle(row);
  const key = handle || row["商品名"];
  const edit = edits[key] || {};
  const parsed = parseProductName(row["商品名"]);
  const missing = new Set<string>();
  const code = row["型番/品番"];
  const kind = edit.kind || parsed.kind;
  const damaged = parsed.damaged || /dmg$/i.test(code);
  const condition = parsed.condition || (damaged ? "A-" : "A");

  const game = translate(row["カテゴリ"], dictionary, missing);
  const base = translate(parsed.base, dictionary, missing);
  const features = [
    ...new Set(parsed.marks.filter((mark) => !isColor(mark)).map((mark) => translate(mark, dictionary, missing))),
  ];
  const colors = parsed.marks
    .filter(isColor)
    .flatMap((mark) => mark.split("・"))
    .map((color) => dictionary.get(color) || "");
  const automaticTitle = [
    kind === "psa" && parsed.grade ? `PSA ${parsed.grade}` : "",
    base,
    parsed.cardNumber,
    ...features,
    "- Japanese",
    game,
  ].filter(Boolean).join(" ");
  const title = normalizeWord(edit.title || automaticTitle).slice(0, 255);

  const yen = toNumber(row["販売価格"]);
  const stock = toNumber(row["在庫数"]);
  const csvWeight = toNumber(row["重量別適用時の重さ"]);
  const defaultWeight = { single: settings.wSingle, box: settings.wBox, psa: settings.wPsa, other: settings.wOther }[kind];
  const weight = Math.round(csvWeight && csvWeight > 0 ? csvWeight : defaultWeight);
  const qty = Math.max(0, Math.floor(Math.min((stock ?? 0) - settings.keepBack, settings.maxQty)));

  const photos = [row["メイン写真"] || row["メイン写真1"] || ""];
  for (let index = 1; index <= 49; index += 1) photos.push(row[`サブ写真${index}`] || "");
  const images = photos.filter(Boolean).map(imageUrl);

  const hasPrice = yen !== null && yen > 0;
  const warnings: string[] = [];
  if (hasJapanese(title)) warnings.push("商品名に日本語が残っている");
  if (!images.length) warnings.push("写真なし");
  if (!hasPrice) warnings.push("価格なし");
  if (stock === null) warnings.push("在庫数が読めない（0として扱う）");
  if (!handle) warnings.push("型番も商品番号もない");
  if (kind === "other") warnings.push("種類を判定できない");
  if (kind === "psa") warnings.push("鑑定番号と現物の写真を確認");

  const price = hasPrice ? convertPrice(yen, settings) : "";
  const publication = row["公開状態"] || "";
  let skip = "";
  if (!handle || !hasPrice) skip = "必要な項目がない";
  else if (settings.skipZero && qty <= 0) skip = "海外に出す在庫がない";
  else if (settings.skipHidden && publication && !["公開", "表示"].includes(publication))
    skip = `おちゃのこで「${publication}」`;
  else if (settings.skipDamaged && damaged) skip = "傷あり";
  else if (settings.minPrice > 0 && Number(price) < settings.minPrice) skip = "最低価格より安い";

  const setCode = normalizeWord(row["サブカテゴリ"]).match(/\b(?:OP|ST|EB|PRB|BT|EX)-?\d{1,2}\b/i)?.[0] || "";
  const tags = [
    ...new Set(
      [game, TYPES[kind], "Japanese", setCode, parsed.cardNumber, ...features, ...colors]
        .filter((tag) => tag && !hasJapanese(tag))
        .map((tag) => tag.replace(/,/g, " ")),
    ),
  ].join(", ");

  const details: [string, string][] = [
    ["Item", title],
    ["Card number", parsed.cardNumber],
    ["Language", "Japanese"],
    ["Grade", kind === "psa" && parsed.grade ? `PSA ${parsed.grade}` : ""],
    ["Condition", kind === "single" ? conditionLabel(condition, settings) : ""],
  ];
  const description =
    `<ul>${details
      .filter(([, value]) => value)
      .map(([name, value]) => `<li><strong>${name}:</strong> ${escapeHtml(value)}</li>`)
      .join("")}</ul>` +
    "<p>Ships from Japan with tracking. Import duties and taxes are the responsibility of the buyer.</p>";

  return {
    key, handle, code, ja: row["商品名"], kind, title, price, yen, stock, qty, weight, tags,
    description, images, warnings, missing: [...missing], skip,
    include: Boolean(handle) && hasPrice && (edit.include ?? !skip),
    canInclude: Boolean(handle) && hasPrice,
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
