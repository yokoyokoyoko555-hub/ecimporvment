import { NextResponse } from "next/server";
import { z } from "zod";
import { pool } from "@/lib/db";
import { isFetchableImageUrl, type BannerCard } from "@/lib/banner";

// バナーの画面: 取込のカード（写真があるか・レア度）を返す
export async function GET(request: Request) {
  const batch = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i).safeParse(new URL(request.url).searchParams.get("batch"));
  if (!batch.success) return NextResponse.json({ error: "取込を選んでください" }, { status: 400 });
  if (!pool) return NextResponse.json({ error: "データベースが接続されていません" }, { status: 503 });
  const batchResult = await pool.query<{ set_name: string; set_code: string | null; source_type: string }>(
    "SELECT set_name,set_code,source_type FROM import_batches WHERE id=$1",
    [batch.data],
  );
  if (!batchResult.rows[0]) return NextResponse.json({ error: "取込が見つかりません" }, { status: 404 });
  const result = await pool.query<{
    id: string; card_number: string; variation_code: string; card_name: string; rarity: string | null; is_parallel: boolean; source_image_url: string | null;
  }>(
    `SELECT id,card_number,variation_code,card_name,rarity,is_parallel,source_image_url FROM cards
     WHERE import_batch_id=$1 ORDER BY card_number,variation_code`,
    [batch.data],
  );
  const cards: BannerCard[] = result.rows.map((row) => ({
    id: row.id,
    cardNumber: row.card_number,
    variationCode: row.variation_code,
    name: row.card_name,
    rarity: row.rarity,
    isParallel: row.is_parallel,
    hasImage: isFetchableImageUrl(row.source_image_url),
  }));
  return NextResponse.json({ batch: batchResult.rows[0], cards });
}
