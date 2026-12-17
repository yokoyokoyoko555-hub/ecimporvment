import { NextResponse } from "next/server";
import { z } from "zod";
import { pool } from "@/lib/db";

const paramsSchema = z.object({ id: z.string().uuid() });

// 型番ごとに、まだ使っている一番大きい枝番に戻す（使っていなければ 0。次は -01 から）
const ROLLBACK_BRANCHES = `UPDATE product_code_sequences s SET last_branch=COALESCE((
    SELECT max(substring(code FROM '-(\\d+)$')::int) FROM (
      SELECT product_code AS code FROM products UNION ALL SELECT product_code FROM legacy_product_codes) used
    WHERE code ~ ('^' || s.base_code || '-\\d+$')), 0), updated_at=now()
  WHERE s.title_key='onepiece' AND s.base_code = ANY($1::text[])`;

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

  // 消した商品の枝番は、残っている商品（と昔のおちゃのこの商品コード）の一番大きい枝番まで戻す。
  // 戻さないと、取り込み直したときに -02・-03 から付いてしまう（2026-12-18 ST-37・38 で起きた）
  const client = await pool.connect();
  let deleted = 0;
  try {
    await client.query("BEGIN");
    const codes = await client.query<{ product_code: string }>(
      `SELECT p.product_code FROM products p JOIN cards c ON c.id=p.card_id
        JOIN import_batches b ON b.id=c.import_batch_id WHERE b.id=$1 AND b.status<>'fetching'`,
      [parsed.data.id],
    );
    const result = await client.query("DELETE FROM import_batches WHERE id=$1 AND status<>'fetching'", [parsed.data.id]);
    deleted = result.rowCount ?? 0;
    const bases = [...new Set(codes.rows.map((row) => /^([A-Z0-9]+)-\d{2,}$/.exec(row.product_code)?.[1]).filter((base): base is string => Boolean(base)))];
    if (deleted && bases.length) await client.query(ROLLBACK_BRANCHES, [bases]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  if (deleted === 0) {
    const exists = await pool.query("SELECT 1 FROM import_batches WHERE id=$1", [parsed.data.id]);
    return exists.rowCount
      ? NextResponse.json({ error: "取得中の取込は削除できません。終わってから削除してください" }, { status: 409 })
      : NextResponse.json({ error: "取込データが見つかりません" }, { status: 404 });
  }
  return NextResponse.json({ deleted: true });
}
