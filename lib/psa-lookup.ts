import { createHmac, randomBytes } from "node:crypto";
import { lookupPsaCert, lookupPsaImages, PsaError, type PsaLabel } from "./psa";
import { maskPsaImage } from "./psa-image";
import { toProductSetInput } from "./shopify-api";
import { AUTO_SETTINGS } from "./shopify-convert-api";
import { GAMES, japaneseTitle, LANGUAGES, lookupNames, PSA_OCHANOKO_SUBCATEGORY, smaregiDepartment, toShopifyItem, type SpecialInput, type SpecialProduct } from "./special-products";

// PSA の鑑定番号から、登録に使う形（日本語名・英語名・ぼかした写真・Shopify の商品）を作る。
// 画面（/special-products の「PSAで調べる」）と、admin の買取画面から呼ぶ窓口（/api/psa/lookup-for-admin）で同じ処理を使う。
// PSA の生の応答は保存も返しもしない（PSA の規約。自社の出品用に変えた結果だけ）

export type PsaSide = "front" | "back";

/** 写真の保存先（psa_images）。テストでは差し替える */
export type SavePsaImage = (row: { id: string; cert: string; side: PsaSide; data: Buffer }) => Promise<void>;

export type PsaLookupDeps = {
  request?: typeof fetch; // PSA への問い合わせ
  download?: typeof fetch; // PSA の写真の取得
  mask?: (input: Buffer, side: PsaSide) => Promise<Buffer>;
  saveImage: SavePsaImage;
  newId?: () => string;
};

/**
 * PSA の写真（表・裏）を取り、鑑定番号・バーコード・QR をぼかして保存し、公開の URL を返す。
 * 取り直すたびに URL を変える（Shopify や画面に前の写真が残らないように）
 */
export async function fetchMaskedPsaImages(cert: string, token: string, origin: string, deps: PsaLookupDeps) {
  const found = await lookupPsaImages(cert, token, deps.request ?? fetch);
  const sides = (["front", "back"] as const).filter((side) => found[side]);
  if (!sides.length) throw new PsaError("PSAにこのカードの写真がありません。写真は自分で撮って入れてください", 404);
  const download = deps.download ?? fetch;
  const mask = deps.mask ?? maskPsaImage;
  const urls: string[] = [];
  for (const side of sides) {
    const response = await download(found[side]!, { cache: "no-store", signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new PsaError(`PSAの写真を取れませんでした（${response.status}）`, 502);
    const masked = await mask(Buffer.from(await response.arrayBuffer()), side);
    const id = (deps.newId ?? (() => randomBytes(16).toString("hex")))();
    await deps.saveImage({ id, cert, side, data: masked });
    urls.push(`${origin}/api/psa-images/${id}.jpg`);
  }
  return urls;
}

/** PSA の調べた結果から、登録の形（SpecialProduct）にする。画面の「PSAで調べる」と同じ入れ方 */
export function psaProductFromLabel(
  label: PsaLabel,
  input: { cert: string; price: number; cost: number | null; images: string[]; game?: SpecialInput["game"]; id: string },
): SpecialProduct {
  const game = label.found.game ?? input.game ?? GAMES[0];
  const names = label.found.card_number ? lookupNames(game, "psa", label.found.card_number) : null;
  return {
    kind: "psa", code: `PSA-${input.cert}`, game, language: label.found.language ?? "ja",
    name: names?.[0] ?? "", name_en: "", set_code: "", card_number: label.found.card_number ?? "",
    features: label.found.features ?? "", cert_number: input.cert, grade: label.grade, box_type: "", shrink: true,
    title_ja: "", title_en: label.found.title_en ?? "",
    price: input.price, overseas_price: null, cost: input.cost, quantity: 1, weight: null, hs_code: "", ochanoko_category: "", ochanoko_subcategory: "", existing_product: false, images: input.images,
    id: input.id, smaregi_exported_at: null, ochanoko_exported_at: null, shopify_exported_at: null, updated_at: "",
  };
}

/** Shopify の URL（handle）に鑑定番号を出さないための番号。同じ鑑定番号なら同じになり、鑑定番号には戻せない */
export function opaqueId(cert: string, secret: string) {
  return createHmac("sha256", secret || "psa").update(cert).digest("hex").slice(0, 12);
}

export type AdminPsaLookup = {
  cert: string;
  code: string;
  department_id: number;
  name_ja: string;
  title_ja: string;
  title_en: string;
  grade: string;
  game: string;
  language: string;
  card_number: string;
  /** おちゃのこのサブカテゴリ（ワンピースは「新たなる皇帝 OP-09」、弾がわからなければゲームの名前）。admin のおちゃのこ用 CSV に使う */
  ochanoko_subcategory: string;
  images: string[];
  shopify_register: boolean;
  shopify_skip?: string;
  shopify_product_input?: ReturnType<typeof toProductSetInput>;
  warnings: string[];
  notes: string[];
};

/**
 * admin の買取画面から: 鑑定番号を調べて、ぼかした写真を保存し、日本語名・英語名・Shopify の商品（ProductSetInput）を返す。
 * 価格 0 円でも Shopify の形を作る（admin が価格を入れたら連携を始める）。在庫の数は入れない（admin が送る）。
 * 写真が取れなくても止めない（warnings に入れる）。ラベルが調べられないとき（回数の上限・見つからない）は PsaError
 */
export async function lookupPsaForAdmin(
  input: { cert: string; price: number; cost: number | null; game?: SpecialInput["game"] },
  options: { token: string; origin: string; words: Record<string, string>; secret: string } & PsaLookupDeps,
): Promise<AdminPsaLookup> {
  const label = await lookupPsaCert(input.cert, options.token, options.request ?? fetch);
  const warnings: string[] = [];
  let images: string[] = [];
  try {
    images = await fetchMaskedPsaImages(input.cert, options.token, options.origin, options);
  } catch (error) {
    if (!(error instanceof PsaError)) console.error("PSA の写真の取り込みに失敗", error);
    warnings.push(`写真: ${error instanceof PsaError ? error.message : "PSAの写真を取り込めませんでした"}（自分で撮って入れてください）`);
  }
  const product = psaProductFromLabel(label, { ...input, images, id: opaqueId(input.cert, options.secret) });
  const item = toShopifyItem(product, AUTO_SETTINGS, options.words);
  const canShopify = item.include && item.canInclude;
  const productInput = canShopify ? toProductSetInput(item, AUTO_SETTINGS, "0") : undefined;
  if (productInput) productInput.variants[0].inventoryQuantities = []; // 在庫は admin が送る
  if (!product.name) warnings.push("日本語のカード名がわかりませんでした。商品名を確かめてください");
  return {
    cert: input.cert, code: product.code, department_id: Number(smaregiDepartment(product)),
    name_ja: product.name, title_ja: japaneseTitle(product), title_en: item.title,
    grade: product.grade, game: product.game, language: LANGUAGES[product.language], card_number: product.card_number,
    ochanoko_subcategory: PSA_OCHANOKO_SUBCATEGORY,
    images,
    shopify_register: canShopify,
    ...(canShopify ? { shopify_product_input: productInput } : { shopify_skip: item.skip || item.warnings.join("、") || "確認が必要" }),
    warnings: [...warnings, ...item.warnings.filter((warning) => warning !== "価格なし")],
    notes: label.notes,
  };
}

/** admin への窓口のエラー（code 付き）。429 は回数の上限、404 は見つからない（admin は手入力に切り替える） */
export function adminErrorFor(error: unknown): { status: number; body: { error: string; code: string } } {
  if (error instanceof PsaError) {
    if (error.status === 429) return { status: 429, body: { error: error.message, code: "rate_limited" } };
    if (error.status === 404) return { status: 404, body: { error: error.message, code: "not_found" } };
    if (error.status === 400) return { status: 400, body: { error: error.message, code: "invalid" } };
    return { status: 502, body: { error: error.message, code: "psa_error" } };
  }
  return { status: 500, body: { error: "PSAで調べられませんでした", code: "failed" } };
}
