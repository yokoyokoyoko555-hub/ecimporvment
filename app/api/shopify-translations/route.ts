import { NextResponse } from "next/server";
import { z } from "zod";
import { pool } from "@/lib/db";
import { normalizeWord } from "@/lib/shopify-csv";

const schema = z.object({
  words: z
    .record(z.string().trim().min(1).max(200), z.string().trim().min(1).max(200))
    .refine((words) => Object.keys(words).length <= 10000, "一度に登録できるのは10,000語までです"),
});

export async function POST(request: Request) {
  if (!pool) return NextResponse.json({ error: "データベースが接続されていません" }, { status: 503 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: "訳の内容を確認してください（1語200文字まで、一度に10,000語まで）" }, { status: 400 });
  // 表記ゆれをそろえた結果、同じ言葉が2つになっても1つにまとめる
  const words = new Map(Object.entries(parsed.data.words).map(([ja, en]) => [normalizeWord(ja), en]));
  words.delete("");
  if (!words.size) return NextResponse.json({ ok: true, saved: 0 });
  try {
    await pool.query(
      `INSERT INTO shopify_translations(ja,en) SELECT * FROM unnest($1::text[],$2::text[])
       ON CONFLICT(ja) DO UPDATE SET en=EXCLUDED.en,updated_at=now()`,
      [[...words.keys()], [...words.values()]],
    );
    return NextResponse.json({ ok: true, saved: words.size });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "訳を保存できませんでした" }, { status: 500 });
  }
}
