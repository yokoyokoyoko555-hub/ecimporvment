import { NextResponse } from "next/server";
import type { z } from "zod";
import { query } from "./db";
import { DESCRIPTION_SOURCE, isNumberedType, type ExistingOchanoko, type ExistingOchanokoByType, NUMBERED_CODES, nextNumberedCode, type NumberedType, type SpecialInput, type SpecialProduct } from "./special-products";

export const COLUMNS = [
  "kind", "code", "game", "language", "name", "name_en", "set_code", "card_number", "features", "cert_number", "grade",
  "box_type", "shrink", "title_ja", "title_en", "price", "overseas_price", "cost", "quantity", "weight", "images", "hs_code",
  "ochanoko_category", "ochanoko_subcategory",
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
export async function codeInUse(code: string) {
  const result = await query(
    `SELECT 1 FROM legacy_product_codes WHERE upper(product_code)=$1
     UNION ALL SELECT 1 FROM products WHERE upper(product_code)=$1 LIMIT 1`,
    [code],
  );
  return Boolean(result.rowCount);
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
