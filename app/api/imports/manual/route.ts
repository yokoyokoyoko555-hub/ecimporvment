import { NextResponse } from "next/server";
import { z } from "zod";
import { pool } from "@/lib/db";
import { insertManualCards, manualCardSchema, productCountOf } from "@/lib/manual-cards";

const schema = z.object({
  titleKey: z.string().trim().min(1),
  setName: z.string().trim().min(1, "商品セット名を入力してください").max(200),
  setCode: z.string().trim().min(1, "セットコードを入力してください").max(40),
  cards: z.array(manualCardSchema).min(1, "カードを1件以上入力してください").max(100),
});

export async function POST(request: Request) {
  if (!pool)
    return NextResponse.json(
      { error: "データベースが接続されていません" },
      { status: 503 },
    );
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message || "入力内容を確認してください",
      },
      { status: 400 },
    );

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const templateResult = await client.query<{
      template_text: string;
      multiple_colors_label: string | null;
      display_name: string;
    }>(
      "SELECT template_text, multiple_colors_label, display_name FROM product_name_templates WHERE title_key=$1",
      [parsed.data.titleKey],
    );
    const template = templateResult.rows[0];
    if (!template)
      throw new Error("選択したタイトルの商品名テンプレートが見つかりません");

    const totalProducts = productCountOf(parsed.data.cards);
    const batchResult = await client.query<{ id: string }>(
      `INSERT INTO import_batches(source_type, source_url, set_name, set_code, status, card_count, fetched_at)
      VALUES($1, 'manual://entry', $2, $3, 'needs_review', $4, now()) RETURNING id`,
      [`manual:${parsed.data.titleKey}`, parsed.data.setName, parsed.data.setCode, totalProducts],
    );
    const batchId = batchResult.rows[0].id;
    const defaultCategory = template.display_name;
    const defaultSubcategory = parsed.data.setName.replace(/\s+【/g, "【").trim();

    await insertManualCards(client, {
      batchId,
      titleKey: parsed.data.titleKey,
      setCode: parsed.data.setCode,
      template,
      defaultCategory,
      defaultSubcategory,
      cards: parsed.data.cards,
    });
    await client.query("COMMIT");
    return NextResponse.json({ id: batchId, cardCount: totalProducts });
  } catch (error) {
    await client.query("ROLLBACK");
    if (error instanceof Error && "code" in error && error.code === "23505") {
      return NextResponse.json(
        { error: "同じ商品コードがすでに登録されています" },
        { status: 409 },
      );
    }
    console.error(error);
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "手動登録に失敗しました",
      },
      { status: 500 },
    );
  } finally {
    client.release();
  }
}
