import { NextResponse } from "next/server";
import { z } from "zod";
import { pool } from "@/lib/db";
import { KINDS, type Kind } from "@/lib/shopify-csv";

const schema = z.object({
  key: z.string().min(1).max(500),
  ja: z.string().min(1).max(500),
  title: z.string().max(255).optional(),
  kind: z.enum(Object.keys(KINDS) as [Kind, ...Kind[]]).optional(),
  include: z.boolean().optional(),
  confirmed: z.array(z.string().max(1000)).max(50).default([]),
});

export async function POST(request: Request) {
  if (!pool) return NextResponse.json({ error: "データベースが接続されていません" }, { status: 503 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: "手直しの内容を確認してください（商品名は255文字まで）" }, { status: 400 });
  const { key, ja, title, kind, include, confirmed } = parsed.data;
  try {
    if (!title && !kind && include === undefined && !confirmed.length)
      await pool.query("DELETE FROM shopify_product_edits WHERE key=$1", [key]);
    else
      await pool.query(
        `INSERT INTO shopify_product_edits(key,ja,title,kind,include,confirmed) VALUES($1,$2,$3,$4,$5,$6)
         ON CONFLICT(key) DO UPDATE SET ja=EXCLUDED.ja,title=EXCLUDED.title,kind=EXCLUDED.kind,
           include=EXCLUDED.include,confirmed=EXCLUDED.confirmed,updated_at=now()`,
        [key, ja, title || null, kind ?? null, include ?? null, confirmed],
      );
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "手直しを保存できませんでした" }, { status: 500 });
  }
}
