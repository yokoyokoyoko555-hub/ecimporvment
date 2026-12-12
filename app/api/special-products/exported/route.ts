import { NextResponse } from "next/server";
import { z } from "zod";
import { pool } from "@/lib/db";
import { fail } from "@/lib/special-products-db";

const schema = z.object({
  ids: z.array(z.string().regex(/^\d{1,18}$/)).min(1).max(5000),
  target: z.enum(["smaregi", "shopify"]),
});

/** 書き出した印を付ける。ファイルを保存できたあとに画面から呼ぶ */
export async function POST(request: Request) {
  if (!pool) return fail("データベースが接続されていません", 503);
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("商品を選んでください", 400);
  const column = parsed.data.target === "smaregi" ? "smaregi_exported_at" : "shopify_exported_at";
  await pool.query(`UPDATE special_products SET ${column}=now() WHERE id=ANY($1::bigint[])`, [parsed.data.ids]);
  return NextResponse.json({ ok: true });
}
