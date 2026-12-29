import { NextResponse } from "next/server";
import { pool, query } from "@/lib/db";
import { specialProductSchema } from "@/lib/special-products";
import { codeInUse, COLUMNS, existingProductError, fail, invalid, listSpecialProducts, saveError, valuesOf } from "@/lib/special-products-db";

export async function POST(request: Request) {
  if (!pool) return fail("データベースが接続されていません", 503);
  const parsed = specialProductSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error);
  try {
    const existing = await existingProductError(parsed.data);
    if (existing) return fail(existing, 409);
    if (await codeInUse(parsed.data.code, parsed.data.existing_product)) return fail("この商品コードは、ほかの商品で使っています", 409);
    const result = await query<{ id: string }>(
      `INSERT INTO special_products(${COLUMNS.join(",")}) VALUES(${COLUMNS.map((_, index) => `$${index + 1}`).join(",")}) RETURNING id::text`,
      valuesOf(parsed.data),
    );
    return NextResponse.json({ product: (await listSpecialProducts([result.rows[0].id]))[0] });
  } catch (error) {
    return saveError(error);
  }
}
