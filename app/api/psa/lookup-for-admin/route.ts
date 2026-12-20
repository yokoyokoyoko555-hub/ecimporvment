import { NextResponse } from "next/server";
import { z } from "zod";
import { pool, query } from "@/lib/db";
import { adminErrorFor, lookupPsaForAdmin, type SavePsaImage } from "@/lib/psa-lookup";
import { publicOrigin } from "@/lib/public-origin";
import { validApiToken } from "@/lib/shopify-convert-api";
import { GAMES } from "@/lib/special-products";

// admin-torecabinks の買取画面から呼ぶ（ログインではなく合言葉 CARDFLOW_API_TOKEN で通す。lib/auth-rules.ts）。
// PSA の鑑定番号を調べ、ぼかした写真を保存して、日本語名・英語名・写真の URL・Shopify の商品（ProductSetInput）を返す。
// エラーは code 付きの JSON: unauthorized(401) / invalid(400) / not_configured(503) / rate_limited(429) / not_found(404) / psa_error(502) / failed(500)
const schema = z.object({
  cert: z.string().trim().transform((value) => value.normalize("NFKC").replace(/\s/g, "")).pipe(z.string().regex(/^\d{5,12}$/)),
  price: z.number().int().min(0).max(100_000_000).default(0), // 0 円でもよい（価格待ちで作る）
  cost: z.number().int().min(0).max(100_000_000).nullable().default(null),
  game: z.enum(GAMES).optional(), // PSA のラベルからわからないときに使う
});

const error = (message: string, code: string, status: number) => NextResponse.json({ error: message, code }, { status });

const saveToDatabase: SavePsaImage = async ({ id, cert, side, data }) => {
  await query(
    `INSERT INTO psa_images (id, cert_number, side, data) VALUES ($1,$2,$3,$4)
     ON CONFLICT (cert_number, side) DO UPDATE SET id=EXCLUDED.id, data=EXCLUDED.data, created_at=now()`,
    [id, cert, side, data],
  );
};

export async function POST(request: Request) {
  if (!validApiToken(request.headers.get("authorization"))) return error("合言葉が違います", "unauthorized", 401);
  const token = process.env.PSA_API_TOKEN?.trim();
  if (!token) return error("PSAの鍵（PSA_API_TOKEN）が設定されていません", "not_configured", 503);
  if (!pool) return error("データベースが接続されていません", "not_configured", 503);
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return error("cert（PSAの鑑定番号の数字）と price・cost（0以上の整数）を送ってください", "invalid", 400);

  try {
    const words: Record<string, string> = {};
    for (const row of (await query<{ ja: string; en: string }>("SELECT ja,en FROM shopify_translations")).rows) words[row.ja] = row.en;
    const result = await lookupPsaForAdmin(parsed.data, {
      token, origin: publicOrigin(request), words, secret: process.env.CARDFLOW_API_TOKEN?.trim() || "", saveImage: saveToDatabase,
    });
    return NextResponse.json(result);
  } catch (caught) {
    const { status, body } = adminErrorFor(caught);
    if (status === 500) console.error("PSA の検索（admin から）に失敗", caught);
    return NextResponse.json(body, { status });
  }
}
