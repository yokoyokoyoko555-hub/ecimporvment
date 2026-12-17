import { NextResponse } from "next/server";
import { z } from "zod";
import { pool } from "@/lib/db";
import { convertForAdmin, validApiToken } from "@/lib/shopify-convert-api";
import type { Edit, Kind } from "@/lib/shopify-csv";

// admin-torecabinks から呼ぶ（ログインではなく合言葉 CARDFLOW_API_TOKEN で通す。lib/auth-rules.ts）
const schema = z.object({
  rows: z.array(z.record(z.string(), z.string().max(20_000))).min(1).max(2000),
});

export async function POST(request: Request) {
  if (!validApiToken(request.headers.get("authorization"))) return NextResponse.json({ error: "合言葉が違います" }, { status: 401 });
  if (!pool) return NextResponse.json({ error: "データベースが接続されていません" }, { status: 503 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "rows（おちゃのこの CSV の行）を送ってください" }, { status: 400 });

  const words: Record<string, string> = {};
  for (const row of (await pool.query<{ ja: string; en: string }>("SELECT ja,en FROM shopify_translations")).rows) words[row.ja] = row.en;
  const edits: Record<string, Edit> = {};
  const saved = await pool.query<{ key: string; ja: string; title: string | null; kind: Kind | null; include: boolean | null; confirmed: string[] }>(
    "SELECT key,ja,title,kind,include,confirmed FROM shopify_product_edits",
  );
  for (const { key, ja, title, kind, include, confirmed } of saved.rows)
    edits[key] = { ja, title: title ?? undefined, kind: kind ?? undefined, include: include ?? undefined, confirmed };

  return NextResponse.json({ results: convertForAdmin(parsed.data.rows, words, edits) });
}
