import { NextResponse } from "next/server";
import { z } from "zod";
import { pool } from "@/lib/db";

const paramsSchema = z.object({ id: z.string().uuid() });

// 取込を削除する（カード・商品も一緒に消える）。おちゃのこ・スマレジに入れた商品は消えない。
// 取得中（fetching）だけは、取得と取り合いにならないように消さない（2026-12-18: 公式から取ったが要らなかった取込も消せるようにした）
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
    "DELETE FROM import_batches WHERE id=$1 AND status<>'fetching'",
    [parsed.data.id],
  );
  if (result.rowCount === 0) {
    const exists = await pool.query("SELECT 1 FROM import_batches WHERE id=$1", [parsed.data.id]);
    return exists.rowCount
      ? NextResponse.json({ error: "取得中の取込は削除できません。終わってから削除してください" }, { status: 409 })
      : NextResponse.json({ error: "取込データが見つかりません" }, { status: 404 });
  }
  return NextResponse.json({ deleted: true });
}
