import { NextResponse } from "next/server";
import { pool, query } from "@/lib/db";
import { ownImageIds, specialProductSchema } from "@/lib/special-products";
import { codeInUse, COLUMNS, existingProductError, fail, invalid, listSpecialProducts, saveError, valuesOf } from "@/lib/special-products-db";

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
    const existing = await existingProductError(parsed.data);
    if (existing) return fail(existing, 409);
    if (current.code !== parsed.data.code) {
      if (current.smaregi_exported_at || current.shopify_exported_at || current.ochanoko_exported_at)
        return fail("書き出したあとの商品コードは変えられません（スマレジ・Shopify・おちゃのこ・在庫管理のつながりが切れるため）", 409);
      if (await codeInUse(parsed.data.code, parsed.data.existing_product)) return fail("この商品コードは、ほかの商品で使っています", 409);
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
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const deleted = await client.query<{ images: string[]; exported: boolean }>(
      `DELETE FROM special_products WHERE id=$1
       RETURNING images, (smaregi_exported_at IS NOT NULL OR shopify_exported_at IS NOT NULL OR ochanoko_exported_at IS NOT NULL) exported`,
      [id],
    );
    if (!deleted.rowCount) {
      await client.query("ROLLBACK");
      return fail("商品が見つかりません", 404);
    }
    // どこにも書き出していない商品の写真で、ほかの商品が使っていないものは一緒に消す（データベースに写真が残り続けないように）。
    // 書き出した商品の写真は、スマレジ・Shopify・おちゃのこ・admin が URL で見ているかもしれないので残す
    const { images, exported } = deleted.rows[0];
    if (!exported) {
      const ids = ownImageIds(images);
      const unused = `NOT EXISTS (SELECT 1 FROM special_products s, unnest(s.images) u WHERE u LIKE '%/' || t.id || '.jpg')`;
      if (ids.psa.length) await client.query(`DELETE FROM psa_images t WHERE t.id = ANY($1) AND ${unused}`, [ids.psa]);
      if (ids.product.length) await client.query(`DELETE FROM product_images t WHERE t.id = ANY($1) AND ${unused}`, [ids.product]);
    }
    await client.query("COMMIT");
    return NextResponse.json({ ok: true });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
