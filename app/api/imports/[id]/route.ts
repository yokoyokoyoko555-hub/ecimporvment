import { NextResponse } from "next/server";
import { z } from "zod";
import { pool } from "@/lib/db";

const paramsSchema = z.object({ id: z.string().uuid() });

// 失敗した取込だけ削除できる。正常に取り込んだ商品データを誤って消さないよう、status='failed' 以外は拒否する。
export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!pool)
    return NextResponse.json({ error: "データベースが接続されていません" }, { status: 503 });
  const parsed = paramsSchema.safeParse(await context.params);
  if (!parsed.success)
    return NextResponse.json({ error: "取込IDが正しくありません" }, { status: 400 });

  const result = await pool.query(
    "DELETE FROM import_batches WHERE id=$1 AND status='failed'",
    [parsed.data.id],
  );
  if (result.rowCount === 0) {
    const exists = await pool.query("SELECT 1 FROM import_batches WHERE id=$1", [parsed.data.id]);
    return exists.rowCount
      ? NextResponse.json({ error: "削除できるのは失敗した取込だけです" }, { status: 409 })
      : NextResponse.json({ error: "取込データが見つかりません" }, { status: 404 });
  }
  return NextResponse.json({ deleted: true });
}
