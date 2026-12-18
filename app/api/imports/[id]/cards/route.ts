import { NextResponse } from "next/server";
import { z } from "zod";
import { pool } from "@/lib/db";
import { insertManualCards, manualCardSchema, productCountOf, titleKeyOfSourceType, type ManualTemplateRow } from "@/lib/manual-cards";
import { ochanokoCategoryName, ochanokoSubcategoryName } from "@/lib/catalog-category";

// 取込の画面の「カードを追加」: 取込元にないカード（ティアワンメディアにないパラレルなど）を、この取込に手で足す
const schema = z.object({
  cards: z.array(manualCardSchema).min(1, "カードを1件以上入力してください").max(100),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!pool) return NextResponse.json({ error: "データベースが接続されていません" }, { status: 503 });
  const { id } = await params;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "入力内容を確認してください" }, { status: 400 });

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const batchResult = await client.query<{ source_type: string; set_name: string; set_code: string | null; status: string }>(
      "SELECT source_type,set_name,set_code,status FROM import_batches WHERE id=$1 FOR UPDATE",
      [id],
    );
    const batch = batchResult.rows[0];
    if (!batch) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "取込が見つかりません" }, { status: 404 });
    }
    if (batch.status === "fetching") throw new Error("取り込みの途中です。終わってから追加してください");

    const titleKey = titleKeyOfSourceType(batch.source_type);
    const templateResult = await client.query<ManualTemplateRow>(
      "SELECT template_text, multiple_colors_label, display_name FROM product_name_templates WHERE title_key=$1",
      [titleKey],
    );
    const template = templateResult.rows[0];
    if (!template) throw new Error("この取込のタイトルの商品名テンプレートが見つかりません");

    // カテゴリとサブカテゴリは、この取込のほかの商品で一番多いものに合わせる
    const usual = await client.query<{ category: string | null; subcategory: string | null }>(
      `SELECT p.category,p.subcategory FROM products p JOIN cards c ON c.id=p.card_id
      WHERE c.import_batch_id=$1 AND p.product_code NOT LIKE '%dmg'
      GROUP BY p.category,p.subcategory ORDER BY count(*) DESC LIMIT 1`,
      [id],
    );
    const defaultCategory =
      usual.rows[0]?.category ||
      (batch.source_type.startsWith("manual:") ? template.display_name : ochanokoCategoryName(batch.source_type, batch.source_type));
    const defaultSubcategory =
      usual.rows[0]?.subcategory ?? (batch.source_type === "onepiece" ? "" : ochanokoSubcategoryName(batch.set_name));

    await insertManualCards(client, {
      batchId: id,
      titleKey,
      setCode: batch.set_code || "",
      template,
      defaultCategory,
      defaultSubcategory,
      cards: parsed.data.cards,
    });
    const added = productCountOf(parsed.data.cards);
    await client.query("UPDATE import_batches SET card_count=card_count+$2 WHERE id=$1", [id, added]);
    await client.query("COMMIT");
    return NextResponse.json({ id, added });
  } catch (error) {
    await client.query("ROLLBACK");
    if (error instanceof Error && "code" in error && error.code === "23505")
      return NextResponse.json({ error: "同じ商品コードがすでに登録されています" }, { status: 409 });
    console.error(error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "カードを追加できませんでした" }, { status: 500 });
  } finally {
    client.release();
  }
}
