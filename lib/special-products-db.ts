import { NextResponse } from "next/server";
import type { z } from "zod";
import { adminReady, fetchAdminSealed } from "./admin-api";
import { query } from "./db";
import { isSupplyCode, nextFileCode, type SupplyType } from "./official-others";
import {
  DESCRIPTION_SOURCE, type ExistingBoxRow, isNumberedType, type ExistingOchanoko, type ExistingOchanokoByType, japaneseTitle, NUMBERED_CODES, nextNumberedCode,
  type NumberedType, pickExistingBox, type SpecialInput, type SpecialProduct,
} from "./special-products";

export const COLUMNS = [
  "kind", "code", "game", "language", "name", "name_en", "set_code", "card_number", "features", "cert_number", "grade",
  "box_type", "shrink", "title_ja", "title_en", "price", "overseas_price", "cost", "quantity", "weight", "images", "hs_code",
  "ochanoko_category", "ochanoko_subcategory", "existing_product",
] as const satisfies readonly (keyof SpecialInput)[];

export const valuesOf = (value: SpecialInput) => COLUMNS.map((column) => value[column]);

export async function listSpecialProducts(ids?: string[]) {
  const result = await query<SpecialProduct>(
    `SELECT id::text,${COLUMNS.join(",")},smaregi_exported_at,shopify_exported_at,ochanoko_exported_at,updated_at
     FROM special_products ${ids ? "WHERE id=ANY($1::bigint[])" : ""} ORDER BY id DESC`,
    ids ? [ids] : [],
  );
  // 画面には文字の日時で渡す
  return JSON.parse(JSON.stringify(result.rows)) as SpecialProduct[];
}

/** ほかの商品が同じコードを使っていないか。大文字と小文字は区別しない（在庫連携が区別しないため） */
/** 商品コードがほかで使われているか。既存の商品につなぐ商品（existing）は、おちゃのこの商品コードを使うので、CardFlow のカードだけ見る */
export async function codeInUse(code: string, existing = false) {
  const result = await query(
    existing
      ? "SELECT 1 FROM products WHERE upper(product_code)=$1 LIMIT 1"
      : `SELECT 1 FROM legacy_product_codes WHERE upper(product_code)=$1
         UNION ALL SELECT 1 FROM products WHERE upper(product_code)=$1 LIMIT 1`,
    [code],
  );
  return Boolean(result.rowCount);
}

/** 既存の商品につなぐ商品が入っていれば、止める理由を返す。admin・スマレジ・おちゃのこにもうあるので、CSV や Shopify への直接登録で二重に作らない */
export function existingProductBlock(products: Pick<SpecialProduct, "code" | "existing_product">[]) {
  const codes = products.filter((product) => product.existing_product).map((product) => product.code);
  return codes.length
    ? fail(`既存の商品につなぐ商品（${codes.slice(0, 5).join("・")}${codes.length > 5 ? " ほか" : ""}）は、「スマレジ・admin・Shopifyに一括登録」で出してください（スマレジ・おちゃのこにもうあるので、二重に作らないため）`, 409)
    : null;
}

/**
 * 既存の未開封品。admin につながっていれば admin の商品（在庫・価格・原価つき）、なければおちゃのこの最新版CSV。読むだけ。
 * 前から売っている BOX は admin・スマレジだけにあり、おちゃのこには入れていない（2026-12-29 ユーザー）
 */
export async function existingSealedRows(): Promise<{ source: "admin" | "ochanoko"; rows: ExistingBoxRow[] }> {
  if (adminReady()) {
    const products = await fetchAdminSealed();
    if (products) return {
      source: "admin",
      rows: products.map((product) => ({
        product_code: product.code, product_name: product.name, sale_price: product.price, is_damaged: /dmg$/i.test(product.code),
        store_stock: product.store_stock, office_stock: product.office_stock, cost: product.cost, has_image: product.has_image,
      })),
    };
  }
  return { source: "ochanoko", rows: await ochanokoSealedRows() };
}

async function ochanokoSealedRows() {
  return (await query<ExistingBoxRow>(
    `SELECT product_code,product_name,sale_price,is_damaged FROM legacy_ochanoko_products
     WHERE product_name LIKE '%未開封%' AND product_code IS NOT NULL AND product_code<>''`,
  )).rows;
}

/**
 * 前から売っているスリーブ（SV10-）・プレイマット（PM-）・ファイル（FILE）。admin の商品（在庫・価格・原価つき）に、
 * おちゃのこの最新版CSV の写真を足す。admin にない（まだ読めない）ものは CSV の商品。読むだけ。
 * adminReadable は、admin がスリーブなども返す版か（admin #89）。ファイルは admin にしかないので、読めないうちは扱わない
 */
export async function existingSupplyRows(type: SupplyType): Promise<{ rows: ExistingBoxRow[]; adminReadable: boolean }> {
  const { source, rows } = await existingSealedRows();
  const isSupply = (row: ExistingBoxRow, wanted: SupplyType) => Boolean(row.product_code && isSupplyCode(wanted, row.product_code));
  const adminReadable = source === "admin" && rows.some((row) => isSupply(row, "sleeve"));
  const admin = adminReadable ? rows.filter((row) => isSupply(row, type)) : [];
  const shop = (await query<ExistingBoxRow>(
    `SELECT product_code,product_name,sale_price,is_damaged,NULLIF(raw_data->>'メイン写真','') AS image FROM legacy_ochanoko_products
     WHERE product_code ~* '^(SV10-|PM-|FILE)'`,
  )).rows.filter((row) => isSupply(row, type));
  const key = (row: ExistingBoxRow) => row.product_code!.trim().toUpperCase();
  const images = new Map(shop.map((row) => [key(row), row.image ?? null]));
  const codes = new Set(admin.map(key));
  return { adminReadable, rows: [...admin.map((row) => ({ ...row, image: images.get(key(row)) ?? null })), ...shop.filter((row) => !codes.has(key(row)))] };
}

/** スリーブ・プレイマット・ファイルの次の商品コード。admin だけにある商品の番号も数える。読むだけ */
export async function nextSupplyCode(type: SupplyType, rows: ExistingBoxRow[]) {
  const codes = rows.map((row) => row.product_code ?? "");
  if (type !== "file") return nextNumberedCode(type, [...codes, await nextCodeBefore(type)]);
  const own = await query<{ code: string }>("SELECT code FROM special_products WHERE code ILIKE 'FILE%'");
  return nextFileCode([...codes, ...own.rows.map((row) => row.code)]);
}
/** CardFlow で数えた次の番号の、1 つ前のコード */
const nextCodeBefore = async (type: NumberedType) => (await nextCode(type)).replace(/\d+$/, (digits) => String(Number(digits) - 1));

/**
 * 既存の商品につなぐ印の商品を保存してよいか。おちゃのこの既存の未開封品に、同じ商品コードで同じ弾の BOX・カートンがあるときだけ。
 * だめなら理由を返す（打ち間違いで、ほかの商品につながないように）
 */
export async function existingProductError(value: SpecialInput) {
  if (!value.existing_product) return null;
  if (value.box_type === "sleeve" || value.box_type === "playmat" || value.box_type === "file") {
    const supplies = (await existingSupplyRows(value.box_type)).rows;
    return supplies.some((row) => row.product_code?.trim().toUpperCase() === value.code.toUpperCase())
      ? null : `店の商品に、商品コード ${value.code} がありません。商品コードを確かめてください`;
  }
  if (value.box_type !== "box" && value.box_type !== "case") return "既存の商品につなげるのは、BOX・カートン・スリーブ・プレイマット・ファイルだけです";
  const { source, rows } = await existingSealedRows();
  const same = rows.filter((row) => row.product_code?.trim().toUpperCase() === value.code.toUpperCase());
  const { match, candidates } = pickExistingBox(same, value.set_code, value.box_type, japaneseTitle(value));
  if (match || candidates.length) return null;
  return `${source === "admin" ? "admin" : "おちゃのこの最新版CSV"}に、商品コード ${value.code} の ${value.set_code} 未開封${value.box_type === "case" ? "カートン" : "BOX"}がありません。商品コードを確かめてください`;
}

/** スリーブ・プレイマット・デッキ販売の次の商品コード。おちゃのこの商品コード（取り込んだCSV）と CardFlow の商品から数える。読むだけ */
export async function nextCode(type: NumberedType) {
  const result = await query<{ code: string }>(
    `SELECT product_code AS code FROM legacy_product_codes WHERE product_code ILIKE $1
     UNION ALL SELECT product_code FROM products WHERE product_code ILIKE $1
     UNION ALL SELECT code FROM special_products WHERE code ILIKE $1`,
    [NUMBERED_CODES[type].like],
  );
  return nextNumberedCode(type, result.rows.map((row) => row.code));
}

/**
 * 種類ごとに、いちばん新しい既存の商品（おちゃのこの商品番号が大きいもの）の商品名・説明・カテゴリ・サブカテゴリ。
 * 説明かカテゴリが空の商品は使わない。おちゃのこから取り込んだCSV（設定の「最新版CSVを取り込む」）を読むだけ
 */
export async function existingOchanoko(types: NumberedType[]) {
  const found: ExistingOchanokoByType = {};
  for (const type of new Set(types)) {
    const row = (await query<ExistingOchanoko>(
      `SELECT product_name AS name, raw_data->>'説明' AS description, category, COALESCE(subcategory,'') AS subcategory
       FROM legacy_ochanoko_products
       WHERE product_code ~* $1 AND COALESCE(raw_data->>'説明','') <> '' AND COALESCE(category,'') <> ''
       ORDER BY CASE WHEN product_number ~ '^[0-9]+$' THEN product_number::bigint END DESC NULLS LAST LIMIT 1`,
      [DESCRIPTION_SOURCE[type].source],
    )).rows[0];
    if (row) found[type] = row;
  }
  return found;
}

/** 商品のうちスリーブ・プレイマット・デッキ販売の種類について、既存の商品を読む */
export const existingOchanokoFor = (products: Pick<SpecialProduct, "box_type">[]) => {
  const types = products.map((product) => product.box_type).filter(isNumberedType);
  return types.length ? existingOchanoko(types) : Promise.resolve({} as ExistingOchanokoByType);
};

export const fail = (error: string, status: number) => NextResponse.json({ error }, { status });
export const invalid = (error: z.ZodError) => fail(error.issues[0]?.message || "入力内容を確認してください", 400);

export function saveError(error: unknown) {
  if (error instanceof Error && "code" in error && error.code === "23505")
    return fail("この商品コードは、もう登録されています", 409);
  console.error(error);
  return fail("商品を保存できませんでした", 500);
}
