import iconv from "iconv-lite";
import { toProductSetInput } from "./shopify-api";
import type { ShopifySettings } from "./shopify-csv";
import { isNumberedType, japaneseTitle, ochanokoPlace, smaregiDepartment, type ExistingOchanokoByType, toShopifyItem, toSjisText, type SpecialProduct } from "./special-products";

// admin-torecabinks の「CardFlow からの一括登録」（POST /api/cardflow/products/register）を呼ぶ。
// PSA・未開封品を 1 回でスマレジ・admin（在庫・原価）・Shopify（作成・公開・連携）に入れる。
// 合言葉は /api/shopify/convert と同じ CARDFLOW_API_TOKEN。ADMIN_API_URL がなければ使わない（今までの CSV のボタンのまま）

const env = (name: string) => process.env[name]?.trim() || "";
export const adminReady = () => Boolean(env("ADMIN_API_URL") && env("CARDFLOW_API_TOKEN").length >= 32);

export type AdminRegisterProduct = {
  code: string; name: string; department_id: number; price: number; cost: number | null; quantity: number;
  image_url: string; category: string; sub_category: string;
  shopify: { register: boolean; product_set_input?: ReturnType<typeof toProductSetInput>; skip?: string };
  // 「既存につなぐ」商品。admin になければ何も作らずに止めてもらう（admin #89 から。前の admin は読まずに無視する）
  existing_only?: boolean;
};

export type AdminRegisterResult = {
  code: string; ok: boolean; error?: string; card_id?: number;
  smaregi?: { status: string; product_id?: string };
  admin?: { status: string; stock_num?: number };
  shopify?: { status: string; ok?: boolean; published?: boolean; enabled?: boolean; price_missing?: boolean; error?: string };
};

/** スマレジの文字コード（CP932）にない文字 */
export const notInSmaregi = (text: string) => [...new Set([...text].filter((char) => iconv.decode(iconv.encode(char, "cp932"), "cp932") !== char))];

/**
 * admin に送る形にする。スマレジの商品名・部門は「スマレジ用CSV」と同じ、Shopify は「Shopifyに登録」と同じ形。
 * 送れない商品は理由（文字列）を返す。Shopify に出せない商品（HS コードがないなど）は、スマレジと admin にだけ入れる
 */
export function toAdminProduct(
  product: SpecialProduct, settings: ShopifySettings, words: Record<string, string>, existing: ExistingOchanokoByType = {},
): AdminRegisterProduct | string {
  const department = Number(smaregiDepartment(product));
  if (!department) return "種類を選び直してください（スマレジの部門IDが決まりません）";
  // admin の商品マスタのカテゴリは、おちゃのこと同じにする（デッキ販売の見分けにも使われる）
  const place = ochanokoPlace(product, existing);
  if (!place.category) return isNumberedType(product.box_type)
    ? "同じ種類の既存の商品が見つからず、カテゴリが決まりません。設定で、おちゃのこの最新版CSVを取り込んでください"
    : "おちゃのこのカテゴリを入力してください";
  const name = toSjisText(japaneseTitle(product));
  const broken = notInSmaregi(name);
  if (broken.length) return `商品名に、スマレジで使えない文字（${broken.join(" ")}）があります`;
  const item = toShopifyItem(product, settings, words);
  const canShopify = item.include && item.canInclude;
  const input = canShopify ? toProductSetInput(item, settings, "0") : undefined;
  if (input) input.variants[0].inventoryQuantities = []; // 在庫は admin が送る
  return {
    code: product.code, name, department_id: department, price: product.price, cost: product.cost, quantity: product.quantity,
    image_url: product.images[0] ?? "", category: place.category, sub_category: place.subcategory,
    ...(product.existing_product ? { existing_only: true } : {}),
    shopify: canShopify ? { register: true, product_set_input: input } : { register: false, skip: item.skip || "確認が必要" },
  };
}

export class AdminApiError extends Error {}

/** admin に送る（1 回 10 件まで）。商品ごとの結果を返す */
export async function registerProductsToAdmin(products: AdminRegisterProduct[], operator: string, request: typeof fetch = fetch): Promise<AdminRegisterResult[]> {
  const response = await request(`${env("ADMIN_API_URL").replace(/\/$/, "")}/api/cardflow/products/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${env("CARDFLOW_API_TOKEN")}` },
    body: JSON.stringify({ operator, products }),
    signal: AbortSignal.timeout(60_000),
  }).catch((error: unknown) => { throw new AdminApiError(`admin につながりません: ${error instanceof Error ? error.message : String(error)}`); });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new AdminApiError(`admin がエラーを返しました（${response.status}）${body.error ? `: ${body.error}` : ""}`);
  }
  return ((await response.json()) as { results: AdminRegisterResult[] }).results;
}

/** admin にある未開封品（GET /api/cardflow/products/sealed）の 1 行。在庫・価格・原価は admin のもの */
export type AdminSealedProduct = {
  code: string; name: string; price: number | null; store_stock: number; office_stock: number; cost: number | null; has_image: boolean;
};

/**
 * admin にある未開封品（名前に「未開封」）を読む。読むだけ（2026-12-29。前から admin・スマレジだけで売っている BOX を、まとめて取得でつなぐ）。
 * admin がまだこの口を持っていなければ（admin #89 の前）null
 */
export async function fetchAdminSealed(request: typeof fetch = fetch): Promise<AdminSealedProduct[] | null> {
  const response = await request(`${env("ADMIN_API_URL").replace(/\/$/, "")}/api/cardflow/products/sealed`, {
    headers: { Authorization: `Bearer ${env("CARDFLOW_API_TOKEN")}` },
    signal: AbortSignal.timeout(20_000),
    cache: "no-store",
  }).catch((error: unknown) => { throw new AdminApiError(`admin につながりません: ${error instanceof Error ? error.message : String(error)}`); });
  if (response.status === 404) return null;
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new AdminApiError(`admin がエラーを返しました（${response.status}）${body.error ? `: ${body.error}` : ""}`);
  }
  const body = (await response.json()) as { products?: AdminSealedProduct[] };
  return Array.isArray(body.products) ? body.products : [];
}

/** 結果から、スマレジ・Shopify に登録済みにしてよいか */
export function exportedFlags(result: AdminRegisterResult) {
  return {
    smaregi: result.ok && ["created", "exists", "linked"].includes(result.smaregi?.status ?? ""),
    // オンラインストアに出せて、連携を始めた（または価格がないので価格待ち）ときだけ。価格を送れなかったときは、もう一度押せるように残す
    shopify: result.ok && ["created_and_linked", "linked"].includes(result.shopify?.status ?? "") && result.shopify?.published !== false
      && (result.shopify?.enabled !== false || result.shopify?.price_missing === true),
  };
}

/** 画面に出す 1 行のまとめ */
export function resultMessage(result: AdminRegisterResult) {
  if (!result.ok) return result.error || "登録できませんでした";
  const shopify = result.shopify;
  const notes = [
    result.smaregi?.status === "exists" && result.admin?.status === "exists" ? "スマレジと admin にもうありました" : "",
    shopify?.status === "failed" ? `Shopify に出せませんでした（${shopify.error}）。もう一度押すと Shopify から続けます` : "",
    shopify?.status === "dry_run" ? "Shopify はお試し中なので作っていません" : "",
    shopify?.status === "off" ? "Shopify の連携が止まっているので作っていません" : "",
    shopify && shopify.published === false ? "Shopify に作りましたが、オンラインストアに出せませんでした" : "",
    shopify && shopify.enabled === false && shopify.price_missing ? "価格がないので、Shopify の在庫はまだ送っていません（admin で価格を入れると始まります）" : "",
    shopify && shopify.enabled === false && shopify.price_missing === false && shopify.status !== "failed"
      ? "Shopify に価格を送れなかったので、連携を始めていません。もう一度押すとやり直します" : "",
  ].filter(Boolean);
  return notes.join(" / ");
}
