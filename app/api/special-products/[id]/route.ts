import { NextResponse } from "next/server";
import { pool, query } from "@/lib/db";
import { specialProductSchema } from "@/lib/special-products";
import { codeInUse, COLUMNS, fail, invalid, listSpecialProducts, saveError, valuesOf } from "@/lib/special-products-db";

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, context: Context) {
  if (!pool) return fail("データベースが接続されていません", 503);
  const { id } = await context.params;
  const parsed = specialProductSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error);
  if (!/^\d{1,18}$/.test(id)) return fail("商品が見つかりません", 404);
  try {
    const [current] = await listSpecialProducts([id]);
    if (!current) return fail("商品が見つかりません", 404);
    if (current.code !== parsed.data.code) {
      if (current.smaregi_exported_at || current.shopify_exported_at || current.ochanoko_exported_at)
        return fail("書き出したあとの商品コードは変えられません（スマレジ・Shopify・おちゃのこ・在庫管理のつながりが切れるため）", 409);
      if (await codeInUse(parsed.data.code)) return fail("この商品コードは、ほかの商品で使っています", 409);
    }
    await query(
      `UPDATE special_products SET ${COLUMNS.map((column, index) => `${column}=$${index + 1}`).join(",")},updated_at=now()
       WHERE id=$${COLUMNS.length + 1}`,
      [...valuesOf(parsed.data), id],
    );
    return NextResponse.json({ product: (await listSpecialProducts([id]))[0] });
  } catch (error) {
    return saveError(error);
  }
}

export async function DELETE(_request: Request, context: Context) {
  if (!pool) return fail("データベースが接続されていません", 503);
  const { id } = await context.params;
  if (!/^\d{1,18}$/.test(id)) return fail("商品が見つかりません", 404);
  const result = await query("DELETE FROM special_products WHERE id=$1", [id]);
  return result.rowCount ? NextResponse.json({ ok: true }) : fail("商品が見つかりません", 404);
}
