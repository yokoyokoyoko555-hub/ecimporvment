import { NextResponse } from "next/server";
import { shopifyReady } from "@/lib/shopify-api";
import { applyHomeRows, listCollections, readHome, writeHome, type HomeRowChange } from "@/lib/shopify-theme-home";

export const maxDuration = 60;

// バナーの画面: Shopify のトップページの商品の段を読む（GET）・入れ替え／並べ替え／出す・隠す／足す・消すを保存する（PUT）
const fail = (error: unknown) => {
  console.error("Shopify のトップページ", error);
  return NextResponse.json({ error: error instanceof Error ? error.message : "Shopify のトップページを扱えませんでした" }, { status: 502 });
};

export async function GET() {
  if (!shopifyReady()) return NextResponse.json({ error: "Shopify の鍵が設定されていません" }, { status: 503 });
  try {
    const [{ rows }, collections] = await Promise.all([readHome(), listCollections()]);
    return NextResponse.json({ rows, collections });
  } catch (error) {
    return fail(error);
  }
}

export async function PUT(request: Request) {
  if (!shopifyReady()) return NextResponse.json({ error: "Shopify の鍵が設定されていません" }, { status: 503 });
  const body = (await request.json().catch(() => ({}))) as { rows?: unknown; removed?: unknown };
  const rows = Array.isArray(body.rows) ? body.rows : null;
  const removed = body.removed === undefined ? [] : Array.isArray(body.removed) && body.removed.every((key) => typeof key === "string") ? (body.removed as string[]) : null;
  if (!removed) return NextResponse.json({ error: "消す段の形が正しくありません" }, { status: 400 });
  if (!rows || !rows.every((row) => row && typeof row === "object" && typeof (row as HomeRowChange).key === "string"))
    return NextResponse.json({ error: "段がありません" }, { status: 400 });
  const changes = (rows as Record<string, unknown>[]).map((row) => ({
    key: String(row.key),
    collection: typeof row.collection === "string" ? row.collection : undefined,
    disabled: typeof row.disabled === "boolean" ? row.disabled : undefined,
  }));
  try {
    // 書く直前に読み直す（そのあいだに店の「カスタマイズ」画面で変えられていたら止める）
    const [{ themeId, group }, collections] = await Promise.all([readHome(), listCollections()]);
    let next;
    try {
      next = applyHomeRows(group, changes, new Set(collections.map((collection) => collection.handle)), removed);
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "直せません" }, { status: 409 });
    }
    await writeHome(themeId, next);
    const after = await readHome();
    return NextResponse.json({ rows: after.rows, collections });
  } catch (error) {
    return fail(error);
  }
}
