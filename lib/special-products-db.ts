import { NextResponse } from "next/server";
import type { z } from "zod";
import { query } from "./db";
import type { SpecialInput, SpecialProduct } from "./special-products";

export const COLUMNS = [
  "kind", "code", "game", "language", "name", "name_en", "set_code", "card_number", "features", "cert_number", "grade",
  "box_type", "shrink", "title_ja", "title_en", "price", "overseas_price", "cost", "quantity", "weight", "images", "hs_code",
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

export const fail = (error: string, status: number) => NextResponse.json({ error }, { status });
export const invalid = (error: z.ZodError) => fail(error.issues[0]?.message || "入力内容を確認してください", 400);

export function saveError(error: unknown) {
  if (error instanceof Error && "code" in error && error.code === "23505")
    return fail("この商品コードは、もう登録されています", 409);
  console.error(error);
  return fail("商品を保存できませんでした", 500);
}
