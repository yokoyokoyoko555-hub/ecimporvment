import { z } from "zod";
import { ONEPIECE_NAMES } from "./onepiece-names";
import { ONEPIECE_SETS } from "./onepiece-sets";
import { convertToShopify, imageUrl, normalizeWord, type ShopifyItem, type ShopifySettings } from "./shopify-csv";
import { DEFAULT_TRANSLATIONS } from "./shopify-translations";

// PSA 鑑定品と未開封 BOX。スマレジと Shopify に同じ商品コードで登録する。おちゃのこにも出すときは任意で CSV を書き出す

export const LANGUAGES = { ja: "日本語版", en: "英語版", zh: "中国版", ko: "韓国版" } as const;
// スリーブ・デッキ販売・プレイマットは 2026-12-24 追加。デッキ販売は店で組んだデッキ（未開封ではない）
export const BOX_TYPES = { box: "BOX", case: "カートン", file: "ファイル", other: "その他", sleeve: "スリーブ", deck: "デッキ販売", playmat: "プレイマット" } as const;
export type BoxType = keyof typeof BOX_TYPES;
// 未開封の画面。BOX・カートン・ファイル・その他・スリーブ・デッキ販売・プレイマットを1つの「未開封品」の画面で扱い、種類は登録のときに選ぶ
export const SEALED_SECTIONS = {
  // 「その他」は新しくは選べない（2026-12-26 ユーザー決定）。前に登録した「その他」の商品は一覧に出し、そのまま直せる（LEGACY_BOX_TYPES）
  sealed: { path: "/sealed", title: "未開封品", types: ["box", "case", "file", "sleeve", "deck", "playmat"] },
} as const satisfies Record<string, { path: string; title: string; types: readonly BoxType[] }>;
/** もう選べないが、前に登録した商品にはある種類 */
export const LEGACY_BOX_TYPES: readonly BoxType[] = ["other"];
export type SealedSection = keyof typeof SEALED_SECTIONS;
// スマレジの部門ID（2026-12-15 決定）。PSA 19、未開封BOX 16（カートンも）、未開封ファイル 17、その他未開封品 20。
// 2026-12-24 追加: スリーブ・プレイマットはサプライ 9、デッキ販売はデッキ 6
const SMAREGI_DEPARTMENTS = { psa: "19", box: "16", case: "16", file: "17", other: "20", sleeve: "9", playmat: "9", deck: "6" } as const;
export const GAMES = [
  "ワンピースカード", "ポケモンカード", "ドラゴンボール", "デジモンカードゲーム", "遊戯王",
  "ディズニー・ロルカナ", "ハリー・ポッター カードゲーム", "ハイキュー!!バボカ!!BREAK", "Xross Stars",
] as const;

const ENGLISH_LANGUAGES = { ja: "Japanese", en: "English", zh: "Chinese", ko: "Korean" } as const;
const CODE_PREFIX = { box: "BOX", case: "CTN", file: "FILE", other: "ETC" } as const;

/**
 * 店で前から使っている続き番号の商品コード（2026-12-24 ユーザー確認）。
 * スリーブ SV10-118（10枚売り）、プレイマット PM-18、デッキ販売 deck056（小文字。番号の商品は deck055-03 の形）。
 * 次の番号は、おちゃのこの商品コード（設定で取り込んだ最新版CSV）と CardFlow の商品のうち一番大きい番号の次
 */
export const NUMBERED_CODES = {
  sleeve: { like: "SV10-%", pattern: /^SV10-(\d+)(?:-\d+)?$/i, format: (n: number) => `SV10-${n}` },
  playmat: { like: "PM-%", pattern: /^PM-(\d+)$/i, format: (n: number) => `PM-${String(n).padStart(2, "0")}` },
  deck: { like: "deck%", pattern: /^deck(\d+)(?:-\d+)?$/i, format: (n: number) => `deck${String(n).padStart(3, "0")}` },
} as const;
/** 説明を写す既存の商品のコード。デッキは番号の商品（deck055-03）ではなく親のデッキ（deck055） */
export const DESCRIPTION_SOURCE: Record<NumberedType, RegExp> = {
  sleeve: NUMBERED_CODES.sleeve.pattern, playmat: NUMBERED_CODES.playmat.pattern, deck: /^deck\d+$/i,
};
export type NumberedType = keyof typeof NUMBERED_CODES;
export const isNumberedType = (value: string): value is NumberedType => value in NUMBERED_CODES;

/** 今あるコードのうち、一番大きい番号の次のコード */
export function nextNumberedCode(type: NumberedType, codes: string[]) {
  const rule = NUMBERED_CODES[type];
  const last = Math.max(0, ...codes.map((code) => Number(code.trim().match(rule.pattern)?.[1] ?? 0)));
  return rule.format(last + 1);
}

/** 商品コードをそろえる。デッキ販売（deck056）だけ前からの決まりで小文字、ほかは大文字 */
export const normalizeProductCode = (value: string) => (/^deck\d/i.test(value) ? value.toLowerCase() : value.toUpperCase());

const text = (max: number) => z.string().trim().max(max).default("");
const yen = z.number().int().max(100_000_000);

// 文字数は、スマレジに入る長さ（商品コード20文字・商品名85文字）に合わせて短めにしている
export const specialProductSchema = z
  .object({
    kind: z.enum(["psa", "box"]),
    code: z.string().trim().overwrite(normalizeProductCode).min(1, "商品コードを入力してください（弾のコードがない商品は、自分で決めて入れます）").regex(/^(?:[A-Z0-9][A-Z0-9-]{0,19}|deck[0-9-]{1,16})$/, "商品コードは半角の英数字とハイフンで、20文字までです"),
    game: z.enum(GAMES),
    language: z.enum(["ja", "en", "zh", "ko"]),
    name: text(100),
    name_en: text(150),
    set_code: text(20),
    card_number: text(30),
    features: text(100),
    cert_number: text(12),
    grade: text(4),
    box_type: z.enum(["", "box", "case", "file", "other", "sleeve", "deck", "playmat"]).default(""),
    // シュリンク付き／なしは使わない（2026-12-24 ユーザー決定）。列は残すが、名前・コード・英語の状態には使わない
    shrink: z.boolean().default(true),
    title_ja: text(85),
    title_en: text(255),
    price: yen.positive("販売価格を入力してください"),
    overseas_price: yen.positive().nullable(),
    cost: yen.nonnegative().nullable(),
    quantity: z.number().int().min(0).max(9999),
    weight: z.number().int().positive().max(100_000).nullable(),
    // カードではない未開封品（ファイル・その他・スリーブ・プレイマット）だけ使う（BOX・カートン・デッキ・PSA はカードの 9504.40）
    hs_code: z.string().trim().regex(/^(\d{4}(\.\d{2}){0,2})?$/, "HSコードは 3926.90 のように、数字4桁（と .2桁）で入れてください").default(""),
    // おちゃのこのカテゴリ・サブカテゴリ。「その他」だけ1つずつ入れる（2026-12-24 ユーザー決定）。ほかの種類は自動で決める
    ochanoko_category: text(50),
    ochanoko_subcategory: text(100),
    // admin・スマレジ・おちゃのこにもうある商品につなぐ（まとめて取得で、おちゃのこの既存の商品が見つかったとき。2026-12-29）
    existing_product: z.boolean().default(false),
    images: z.array(z.url({ protocol: /^https$/, error: "写真は、おちゃのこの画像のファイル名（例: psa-1.jpg）か https:// で始まるURLを1行に1つ入れてください" }).max(1000).refine((url) => !/\.ocnk\.net\/admin\//.test(url), "おちゃのこの管理画面のURLは使えません。画像のファイル名を入れてください")).max(20),
  })
  .superRefine((value, context) => {
    const fail = (message: string) => context.addIssue({ code: "custom", message });
    if (value.kind === "psa") {
      if (!/^\d{5,12}$/.test(value.cert_number)) fail("PSAの鑑定番号を数字で入力してください");
      // PSA で調べられなかったときは、日本語と英語の商品名を手で入れれば登録できる
      const manual = Boolean(value.title_ja && value.title_en);
      if (!manual && !value.name) fail("PSAで調べるか、日本語と英語の商品名を入力してください");
      if (value.grade ? !/^(?:10|[1-9](?:\.5)?)$/.test(value.grade) : !manual) fail("グレードを読めません。日本語と英語の商品名を手で入力してください");
      if (value.quantity > 1) fail("PSAは1枚ずつ別の商品にするので、数は1までです");
    } else {
      if (!value.name) fail("名前を入力してください");
      if (!value.box_type) fail("種類（BOX・カートン・ファイルなど）を選んでください");
      if (value.box_type === "other" && !(value.ochanoko_category && value.ochanoko_subcategory)) fail("「その他」は、おちゃのこのカテゴリとサブカテゴリを入力してください");
    }
    if (japaneseTitle(value).length > 85) fail("商品名が長すぎます（85文字まで）");
  });

export type SpecialInput = z.infer<typeof specialProductSchema>;
export type SpecialProduct = SpecialInput & {
  id: string;
  smaregi_exported_at: string | null;
  ochanoko_exported_at: string | null;
  shopify_exported_at: string | null;
  updated_at: string;
};
// 商品名と商品コードを決める項目。入力の途中でも使う
type Draft = Pick<SpecialInput, "kind" | "code" | "game" | "language" | "name" | "set_code" | "card_number" | "features" | "cert_number" | "grade" | "box_type" | "shrink" | "title_ja">;

/**
 * 「まとめて取得」の弾のコードの並びを読む（2026-12-29）。区切りは , 、 空白 改行。
 * 「OP-01〜OP-12」「OP01~OP12」「OP-01〜12」は続きの弾に広げる。同じものは1つにし、MAX_SET_LIST 個まで
 */
export const MAX_SET_LIST = 30;
export function parseSetCodeList(text: string): { codes: string[]; errors: string[] } {
  const codes: string[] = [];
  const errors: string[] = [];
  const add = (code: string) => { if (!codes.includes(code)) codes.push(code); };
  const tokens = text.normalize("NFKC").toUpperCase().replace(/\s*[〜~]\s*/g, "~").split(/[\s,、]+/).filter(Boolean);
  for (const token of tokens) {
    const range = token.match(/^([A-Z]+)-?(\d{1,2})~(?:([A-Z]+)-?)?(\d{1,2})$/);
    if (range) {
      const [, prefix, from, otherPrefix, to] = range;
      if ((otherPrefix && otherPrefix !== prefix) || Number(to) < Number(from) || Number(to) - Number(from) >= MAX_SET_LIST) {
        errors.push(token);
        continue;
      }
      for (let n = Number(from); n <= Number(to); n++) add(normalizeSetCode(`${prefix}${n}`));
      continue;
    }
    if (/^[A-Z]+-?\d{1,2}$/.test(token)) add(normalizeSetCode(token));
    else errors.push(token);
  }
  return { codes: codes.slice(0, MAX_SET_LIST), errors };
}

/** 既存の商品の行。admin の未開封品（在庫・原価つき）か、おちゃのこの最新版CSV */
export type ExistingBoxRow = {
  product_code: string | null; product_name: string; sale_price: number | null; is_damaged: boolean;
  store_stock?: number; office_stock?: number; cost?: number | null; has_image?: boolean;
  image?: string | null; // おちゃのこのメイン写真（ファイル名）
};
export type ExistingBoxMatch = {
  code: string; name: string; price: number | null;
  store_stock?: number; office_stock?: number; cost?: number | null; has_image?: boolean;
};

const comparableName = (value: string) => value.normalize("NFKC").replace(/\s/g, "").replace(/「/g, "『").replace(/」/g, "』").toUpperCase();

/**
 * 弾の BOX・カートンに当たる、おちゃのこの既存の商品を選ぶ。商品名に弾のコード（OP01・OP-01）と「未開封」と BOX（カートン）があるもの。
 * 傷あり・ほかの言語の版は除く。商品名がこの画面の名前と同じものが1つならそれ、なければ商品コードが1つに決まるときだけ。
 * 決まらなければ候補（5件まで）を返す（画面で選ぶ）
 */
export function pickExistingBox(rows: ExistingBoxRow[], setCode: string, boxType: "box" | "case", expectedName: string):
  { match: ExistingBoxMatch | null; candidates: ExistingBoxMatch[] } {
  const set = setCode.replace(/[^A-Za-z0-9]/g, "").toUpperCase().match(/^([A-Z]+)(\d+)$/);
  if (!set) return { match: null, candidates: [] };
  const code = new RegExp(`(?<![A-Z0-9])${set[1]}-?0*${Number(set[2])}(?![0-9])`);
  const isCase = (name: string) => /カートン|CASE/.test(name);
  const found = rows.filter((row) => row.product_code?.trim() && !row.is_damaged)
    .filter((row) => {
      const name = comparableName(row.product_name);
      if (!code.test(name) || !name.includes("未開封") || /(英語|中国|韓国)版/.test(name)) return false;
      return boxType === "case" ? isCase(name) : /BOX|ボックス/.test(name) && !isCase(name);
    })
    .map((row) => ({
      code: row.product_code!.trim(), name: row.product_name, price: row.sale_price,
      ...(row.store_stock === undefined ? {} : { store_stock: row.store_stock, office_stock: row.office_stock ?? 0, cost: row.cost ?? null, has_image: Boolean(row.has_image) }),
    }));
  const exact = found.filter((row) => comparableName(row.name) === comparableName(expectedName));
  if (exact.length === 1) return { match: exact[0], candidates: [] };
  if (new Set(found.map((row) => row.code.toUpperCase())).size === 1) return { match: found[0], candidates: [] };
  return { match: null, candidates: found.slice(0, 5) };
}

/** 「op01」「OP-1」などを「OP-01」にそろえる */
export function normalizeSetCode(value: string) {
  const code = normalizeWord(value).toUpperCase();
  const match = code.match(/^([A-Z]+)-?(\d{1,2})$/);
  return match ? `${match[1]}-${match[2].padStart(2, "0")}` : code;
}

/** 写真の欄を読む。ファイル名だけなら、おちゃのこの画像管理（product フォルダ）の公開URLにする */
export const readImages = (value: string) =>
  value.split(/\n/).map((line) => line.trim()).filter(Boolean)
    .map((line) => (/^[^/\\:?#]+\.(?:jpe?g|png|gif|webp)$/i.test(line) ? imageUrl(line) : line));

export const normalizeCardNumber = (value: string) => normalizeWord(value).toUpperCase();

/** 商品コードの案。決まらないときは空 */
export function suggestCode(value: Pick<Draft, "kind" | "cert_number" | "box_type" | "set_code" | "language">) {
  if (value.kind === "psa") return value.cert_number ? `PSA-${value.cert_number}` : "";
  // スリーブ・プレイマット・デッキ販売は続き番号（データベースから次の番号を取る）
  if (!value.box_type || isNumberedType(value.box_type)) return "";
  const set = value.set_code.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  if (!set || !value.box_type) return "";
  // BOX は店（スマレジ・admin）の決まり「BOX17」「BOXEB05」「BOXPRB01」に合わせる（ブースターの OP は付けない。2026-12-29）。
  // スマレジにだけある BOX でも、同じ商品コードなら admin がスマレジの商品を使い、二重に作らない
  if (value.box_type === "box") return `BOX${set.replace(/^OP(?=\d)/, "")}${value.language === "ja" ? "" : `-${value.language.toUpperCase()}`}`;
  return [
    CODE_PREFIX[value.box_type as keyof typeof CODE_PREFIX], set,
    value.language === "ja" ? "" : value.language.toUpperCase(),
  ].filter(Boolean).join("-");
}

/** 型番・弾のコードから、公式の名前を引く（ワンピースだけ） */
export function lookupNames(game: string, kind: "psa" | "box", code: string) {
  if (game !== "ワンピースカード") return null;
  const names = kind === "psa" ? ONEPIECE_NAMES[code] : ONEPIECE_SETS[code];
  // 公式リストは「モンキー・Ｄ・ルフィ」と全角なので、国内サイトと同じ半角にそろえる
  return names ? ([normalizeWord(names[0]), names[1]] as const) : null;
}

const series = (code: string): readonly [string, string] =>
  code.startsWith("PRB") ? ["プレミアムブースター", "Premium Booster"]
    : code.startsWith("EB") ? ["エクストラブースター", "Extra Booster"]
      : code.startsWith("OP") ? ["ブースターパック", "Booster"]
        : ["", ""];

/** スマレジの商品名 */
export function japaneseTitle(value: Draft) {
  if (value.title_ja) return value.title_ja;
  const mark = (inner: string) => (inner ? `【${inner}】` : "");
  const language = value.language === "ja" ? "" : mark(LANGUAGES[value.language]);
  if (value.kind === "psa")
    return `${mark(`PSA${value.grade}`)}${value.name}${mark(value.features)}${mark(value.card_number)}${language}`;
  // BOX・カートンは「OP01『ROMANCE DAWN』未開封BOX」（弾のコードはハイフンなし）。2026-12-24 ユーザー決定
  if (value.box_type === "box" || value.box_type === "case") {
    const set = value.set_code.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    return `${set}${value.name ? `『${value.name}』` : ""}未開封${BOX_TYPES[value.box_type]}${language}`;
  }
  // スリーブは今の店の形「【10枚】オフィシャルカードスリーブ9 ユースタス・キッド【スリーブ】【33】」。最後の番号は商品コード SV10-33 の番号
  if (value.box_type === "sleeve") {
    const number = value.code.match(/^SV\d+-([A-Z]*\d+)/i)?.[1];
    return `【10枚】${value.name}【スリーブ】${mark(number ?? "")}${language}`;
  }
  // ファイル・その他は名前のまま（名前に「ファイル」などを入れる）
  return `${value.name}${mark(value.set_code)}${language}`;
}

/** BOX の英語の商品名。PSA は Shopify の変換（公式の英語名と辞書）に任せる */
function boxTitle(value: SpecialInput) {
  const label = value.box_type === "box" || value.box_type === "case"
    ? `${series(value.set_code)[1]} ${value.box_type === "case" ? "Case" : "Box"}`.trim() : "";
  const version = ENGLISH_LANGUAGES[value.language];
  return [
    value.name_en || value.name, value.set_code, label,
    `- ${version}`, DEFAULT_TRANSLATIONS[value.game],
  ].filter(Boolean).join(" ");
}

/** Shopify の商品に変える。英語名・タグ・説明・税関用CSVは、おちゃのこのCSVと同じ仕組みを使う */
export function toShopifyItem(value: SpecialProduct, settings: ShopifySettings, words: Record<string, string>): ShopifyItem {
  const row = {
    "商品名": japaneseTitle({ ...value, title_ja: "" }),
    "型番/品番": value.code,
    "カテゴリ": value.game,
    "サブカテゴリ": value.set_code || value.card_number.replace(/^([A-Z]+)(\d{2})-.*$/, "$1-$2"),
    "販売価格": String(value.overseas_price ?? value.price),
    "在庫数": String(value.quantity),
    "重量別適用時の重さ": value.weight ? String(value.weight) : "",
    "鑑定番号": value.cert_number,
    "メイン写真": value.images[0] ?? "",
    ...Object.fromEntries(value.images.slice(1).map((url, index) => [`サブ写真${index + 1}`, url])),
    "英語の状態": value.box_type === "deck" ? "Complete deck assembled by our store" : "Factory sealed, unopened",
  };
  const [item] = convertToShopify(
    [row],
    {
      ...settings,
      // 国内に残す枚数や最低価格は、1枚ずつ選んで出す商品には使わない
      keepBack: 0, maxQty: 0, minPrice: 0, skipZero: false, skipHidden: false, skipDamaged: false,
      // 海外の価格を決めてあれば、通貨を換えるだけにする
      ...(value.overseas_price ? { markup: 0, exTax: false } : {}),
    },
    words,
    {
      [value.code.toLowerCase()]: {
        // ファイル・その他はカードではないので、種類を「その他」にする（HS コードは下で1つずつ入れたものを使う）
        kind: notCards(value) ? "other" : value.kind,
        title: value.title_en || (value.kind === "box" ? boxTitle(value) : undefined),
        confirmed: ["鑑定番号と現物の写真を確認"],
      },
    },
  );
  if (notCards(value)) {
    item.hsCode = value.hs_code;
    if (!value.hs_code) {
      item.include = false;
      item.canInclude = false;
      item.skip = "HSコードがない（ファイル・その他は、商品ごとに入れてください）";
    }
  }
  // Shopify の URL（handle）に鑑定番号を出さないように、PSA は登録の番号で作る
  if (value.kind === "psa") item.handle = ["psa", value.card_number, value.grade && `${value.grade}`, value.id]
    .map((part) => String(part).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")).filter(Boolean).join("-");
  return item;
}

/** カードではない未開封品（ファイル・その他・スリーブ・プレイマット）。HS コードは商品ごとに入れる */
export const notCards = (value: Pick<SpecialInput, "kind" | "box_type">) =>
  value.kind === "box" && ["file", "other", "sleeve", "playmat"].includes(value.box_type);

// CP932 にない形の記号を、同じ見た目のものに置きかえる
export const toSjisText = (value: string) =>
  value.replace(/〜/g, "～").replace(/−/g, "－").replace(/[–—]/g, "―").replace(/‼/g, "!!").replace(/\s+/g, " ");

/** スマレジの部門ID */
export const smaregiDepartment = (value: Pick<SpecialInput, "kind" | "box_type">) =>
  value.kind === "psa" ? SMAREGI_DEPARTMENTS.psa : value.box_type ? SMAREGI_DEPARTMENTS[value.box_type] : "";

/** スマレジの商品CSV（7列）の行 */
export const toSmaregiRow = (value: SpecialInput) =>
  ["", smaregiDepartment(value), value.code, toSjisText(japaneseTitle(value)), value.cost === null ? "" : String(value.cost), String(value.price), "0"];

/** おちゃのこのカテゴリとサブカテゴリ */
export type OchanokoPlace = { category: string; subcategory: string };
/** 同じ種類の既存の商品（おちゃのこから取り込んだCSV）の商品名・説明・カテゴリ・サブカテゴリ。スリーブ・プレイマット・デッキ販売に使う */
export type ExistingOchanoko = OchanokoPlace & { name: string; description: string };
export type ExistingOchanokoByType = Partial<Record<NumberedType, ExistingOchanoko>>;

// おちゃのこのカテゴリ（2026-12-24 ユーザー決定）。
// PSA は「鑑定品」のサブカテゴリ「PSA」（2026-12-25 決定）、BOX・カートン・ファイルは「未開封品」の BOX・カートン・ファイル、
// その他は1つずつ入れる、スリーブ・デッキ販売・プレイマットは今おちゃのこにある同じ種類の商品と同じ
export const PSA_OCHANOKO_CATEGORY = "鑑定品";
export const PSA_OCHANOKO_SUBCATEGORY = "PSA";
const SEALED_PLACES = {
  box: { category: "未開封品", subcategory: "BOX" },
  case: { category: "未開封品", subcategory: "カートン" },
  file: { category: "未開封品", subcategory: "ファイル" },
} as const satisfies Partial<Record<BoxType, OchanokoPlace>>;

/** おちゃのこのカテゴリとサブカテゴリ。決まらなければ空 */
export function ochanokoPlace(
  value: Pick<SpecialInput, "kind" | "box_type" | "game" | "set_code" | "card_number" | "ochanoko_category" | "ochanoko_subcategory">,
  existing: ExistingOchanokoByType = {},
): OchanokoPlace {
  if (value.kind === "psa") return { category: PSA_OCHANOKO_CATEGORY, subcategory: PSA_OCHANOKO_SUBCATEGORY };
  if (value.box_type === "other") return { category: value.ochanoko_category, subcategory: value.ochanoko_subcategory };
  if (isNumberedType(value.box_type)) {
    const found = existing[value.box_type];
    return { category: found?.category ?? "", subcategory: found?.subcategory ?? "" };
  }
  return value.box_type ? SEALED_PLACES[value.box_type] : { category: "", subcategory: "" };
}

/** サブカテゴリに使う弾のコード（PSA は型番から。OP09-119 → OP-09）。弾がなければ空 */
export function subcategorySetCode(value: Pick<SpecialInput, "kind" | "set_code" | "card_number">) {
  const code = value.kind === "psa" ? normalizeSetCode(value.card_number.replace(/^([A-Z]+\d{1,2})-.*$/i, "$1")) : normalizeSetCode(value.set_code);
  return /^[A-Z]+-\d{2}$/.test(code) ? code : "";
}

/**
 * おちゃのこのサブカテゴリ。ワンピースは「新たなる皇帝 OP-09」、わからない弾は弾のコード、弾がなければゲームの名前。
 * 一覧（onepiece-sets.ts）にない新しい弾は、公式サイトから取った名前（officialNames。キーは OP19 の形）を使う
 */
export function ochanokoSubcategory(value: Pick<SpecialInput, "kind" | "game" | "set_code" | "card_number">, officialNames: Record<string, string> = {}) {
  const code = subcategorySetCode(value);
  if (!code) return value.game;
  const name = value.game === "ワンピースカード" ? ONEPIECE_SETS[code]?.[0] ?? officialNames[code.replace("-", "")] : undefined;
  return name ? `${normalizeWord(name)} ${code}` : code;
}

const OCHANOKO_IMAGE_BASE = imageUrl("");

/**
 * おちゃのこの画像管理に入れるファイル名。もとからおちゃのこにある写真はそのファイル名、ほかは書き出す名前。
 * PSA は鑑定番号を写真の名前に出さないように、登録の番号で名前を付ける
 */
export function ochanokoImageNames(value: Pick<SpecialProduct, "id" | "kind" | "code" | "images">) {
  const base = value.kind === "psa" ? `psa-${value.id}` : value.code.toLowerCase();
  return value.images.map((url, index) => {
    if (url.startsWith(OCHANOKO_IMAGE_BASE)) return { url, name: decodeURIComponent(url.slice(OCHANOKO_IMAGE_BASE.length)), upload: false };
    return { url, name: `${base}${index ? `-${index + 1}` : ""}.jpg`, upload: true };
  });
}

const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const SHOP_NOTICE = [
  "コチラの商品は店頭との併売商品となっております。<br />",
  "入金確認後に商品をご確保する関係上、ご用意できない可能性がございます。<br />",
  "その場合の代金は全額ご返金させていただきます。<br />",
  "ご了承ください。<br /><br />",
].join("");
const CONDITION_LINK = "状態表記に関しては<a href='https://torecabinks.ocnk.net/page/1' class='product-attention-text' target='_blank'>コチラ</a>をご確認ください。";
const SHIPPING_LINK = "発送方法・送料に関しては<a href='https://torecabinks.ocnk.net/help#help_charge' class='product-attention-text' target='_blank'>コチラ</a>をご確認ください。";
const section = (heading: string, body: string, line = true) =>
  `<div class='product-heading bold'>${heading}</div>${line ? "<div class='product-heading-line'></div>" : ""}<div class='product-detail'>${body}</div>`;

/** 説明に出す弾の名前。プロモ（P-001 など）は「プロモ」、サブカテゴリがゲームの名前（弾がない）なら出さない */
function descriptionSetName(value: Pick<SpecialInput, "game" | "card_number">, subcategory: string) {
  if (/^P-\d+/i.test(value.card_number)) return "プロモ";
  return subcategory === value.game ? "" : subcategory.replace(/\s+[A-Z]+-\d{2}$/, "");
}

/**
 * おちゃのこの商品説明（HTML）。今おちゃのこに出しているページと同じ形（2026-12-24 ユーザー指定）。
 * - PSA: 併売のお断り・弾・商品名、PSA鑑定済み商品、15,000円以上でゆうパケット送料無料。鑑定番号は出さない
 * - 未開封BOX・カートン・その他: 商品名の販売、新品商品、ゆうパックのみ
 * - ファイル: 弾・商品名、状態 A、ゆうパケット一律250円・10,000円以上で送料無料
 * 「説明：改行をBRタグに置換」がどちらでも同じに見えるよう、改行を入れずに1行で出す
 */
export function ochanokoDescription(value: Pick<SpecialInput, "kind" | "box_type" | "game" | "card_number">, title: string, subcategory = "") {
  if (value.kind === "psa") {
    const setName = descriptionSetName(value, subcategory);
    return `<div class='product-info'>${[
      section("商品詳細", `${SHOP_NOTICE}${setName ? `${escapeHtml(setName)}<br />` : ""}${escapeHtml(title)}`),
      section("状態に関して", [
        "この商品は<span class='product-attention-text font-red'>PSA鑑定済み商品</span>になります。<br />",
        "鑑定機関によって定められたグレードをもとに販売をさせていただいておりますため、状態による返品・交換につきましては対応いたしかねます。",
      ].join("")),
      section("発送方法・送料に関して", [
        "<span class='product-attention-text font-red'>15,000円以上購入でゆうパケット送料無料</span><br />",
        "※ご購入内容により発送方法に「ゆうパケット」をお選びいただけない場合がございます。<br />",
        SHIPPING_LINK,
      ].join("")),
    ].join("")}</div>`;
  }
  if (value.kind !== "box") return "";
  // ファイルは、今おちゃのこに出しているファイルのページと同じ形（状態 A・ゆうパケット）
  if (value.box_type === "file") {
    const setName = descriptionSetName(value, subcategory);
    return `<div class='product-info'>${[
      section("商品詳細", `${setName ? `${escapeHtml(setName)}<br />` : ""}${escapeHtml(title)}`),
      section("状態に関して", `この商品の状態は<span class='product-attention-text font-red'>A</span>になります。<br />${CONDITION_LINK}`),
      section("発送方法・送料に関して", [
        "ゆうパケットで発送の場合は<span class='product-attention-text font-red'>一律250円</span>になります。<br />",
        "<span class='product-attention-text font-red'>10,000円以上購入で送料無料</span><br />",
        `${SHIPPING_LINK}<br />`,
        "入金確認から<span class='product-attention-text font-red'>24時間</span>以内に発送いたします。",
      ].join("")),
    ].join("")}</div>`;
  }
  // スリーブ・デッキ販売・プレイマットは既存の商品の説明を使う（toOchanokoValues の existing）
  if (value.box_type !== "box" && value.box_type !== "case" && value.box_type !== "other") return "";
  return `<div class='product-info'>${[
    section("商品詳細", `<span class='product-attention-text bold'>${escapeHtml(title)}</span><br />の販売となります。`, false),
    section("状態に関して", `この商品の状態は<span class='product-attention-text font-red'>新品商品</span>になります。<br />${CONDITION_LINK}`),
    section("発送方法・送料に関して", [
      "<span class='product-attention-text font-red'>本商品はゆうパックのみの配送となります</span><br />",
      `${SHIPPING_LINK}<br />`,
      "入金確認から<span class='product-attention-text font-red'>原則24時間</span>以内に発送いたします。",
    ].join("")),
  ].join("")}</div>`;
}

/**
 * 既存の商品の説明を、新しい商品の説明にする（2026-12-24 ユーザー決定: スリーブ・デッキ販売・プレイマットの説明は既存と同じ）。
 * 説明の中に既存の商品名があれば、新しい商品名に置きかえる
 */
export function reuseDescription(existing: Pick<ExistingOchanoko, "name" | "description">, title: string) {
  return existing.name ? existing.description.split(existing.name).join(escapeHtml(title)) : existing.description;
}

/** おちゃのこの商品CSVの値（列の名前 → 値）。新しい商品として入れる（商品番号は空） */
export function toOchanokoValues(
  value: SpecialProduct, officialNames: Record<string, string> = {}, existing: ExistingOchanokoByType = {},
): Record<string, string | number> {
  const title = japaneseTitle(value);
  const place = ochanokoPlace(value, existing);
  // 説明に出す弾の名前は、カテゴリによらず弾から作る
  const setSubcategory = ochanokoSubcategory(value, officialNames);
  const names = ochanokoImageNames(value).map((image) => image.name);
  return {
    "商品名": title,
    "型番/品番": value.code,
    "カテゴリ": place.category,
    "サブカテゴリ": place.subcategory,
    "販売価格": value.price,
    "ポイント発行除外": 1,
    "在庫数": value.quantity,
    ...(names[0] ? { "メイン写真": names[0] } : {}),
    ...Object.fromEntries(names.slice(1, 50).map((name, index) => [`サブ写真${index + 1}`, name])),
    "説明": isNumberedType(value.box_type)
      ? (existing[value.box_type] ? reuseDescription(existing[value.box_type]!, title) : "")
      : ochanokoDescription(value, title, setSubcategory),
    "SEO：タイトル": title,
    "SEO：ディスクリプション": `${title}の商品詳細です。`,
    "公開状態": "表示",
  };
}

/**
 * 商品の写真の URL から、CardFlow が持っている写真（PSA の写真・未開封品の写真）の ID を取り出す。
 * 商品を消したときに、ほかで使っていない写真を消すため。外部の URL は対象にしない
 */
export function ownImageIds(urls: string[]) {
  const psa = new Set<string>();
  const product = new Set<string>();
  for (const url of urls) {
    const found = url.match(/\/api\/(psa-images|product-images)\/([0-9a-f]{32})\.jpg$/);
    if (found) (found[1] === "psa-images" ? psa : product).add(found[2]);
  }
  return { psa: [...psa], product: [...product] };
}
