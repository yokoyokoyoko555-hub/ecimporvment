import { NextResponse } from "next/server";
import { z } from "zod";
import { pool } from "@/lib/db";
import { relayImage } from "@/lib/banner-image";

// バナーの画面: カードの写真（取込元の画像）を中継する
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i).safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "カードが正しくありません" }, { status: 400 });
  if (!pool) return NextResponse.json({ error: "データベースが接続されていません" }, { status: 503 });
  const result = await pool.query<{ source_image_url: string | null }>("SELECT source_image_url FROM cards WHERE id=$1", [id.data]);
  if (!result.rows[0]) return NextResponse.json({ error: "カードが見つかりません" }, { status: 404 });
  return relayImage(result.rows[0].source_image_url);
}
