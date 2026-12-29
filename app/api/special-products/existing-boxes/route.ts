import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { japaneseTitle, lookupNames, MAX_SET_LIST, normalizeSetCode, pickExistingBox, type ExistingBoxMatch } from "@/lib/special-products";
import { AdminApiError, adminReady } from "@/lib/admin-api";
import { existingSealedRows, fail } from "@/lib/special-products-db";

// まとめて取得（2026-12-29）: 弾の BOX・カートンが、admin にある未開封品（つながっていなければ、おちゃのこの最新版CSV）にあるか探す。読むだけ
//   ?type=box|case&codes=OP-01,OP-02 … 弾ごとに、見つかった商品（商品コード・名前・価格・admin の在庫と原価）か、決まらないときの候補を返す
export async function GET(request: Request) {
  if (!pool) return fail("データベースが接続されていません", 503);
  const params = new URL(request.url).searchParams;
  const type = params.get("type");
  if (type !== "box" && type !== "case") return fail("種類は BOX かカートンにしてください", 400);
  const codes = [...new Set((params.get("codes") ?? "").split(",").map((code) => normalizeSetCode(code.trim())).filter(Boolean))];
  if (!codes.length || codes.length > MAX_SET_LIST) return fail(`弾のコードを1〜${MAX_SET_LIST}個入れてください`, 400);
  let source: "admin" | "ochanoko";
  let rows;
  try {
    ({ source, rows } = await existingSealedRows());
  } catch (error) {
    if (error instanceof AdminApiError) return fail(`admin の商品を読めませんでした（${error.message}）`, 502);
    throw error;
  }
  const found: Record<string, { match: ExistingBoxMatch | null; candidates: ExistingBoxMatch[] }> = {};
  for (const setCode of codes) {
    const name = lookupNames("ワンピースカード", "box", setCode)?.[0] ?? "";
    const title = japaneseTitle({
      kind: "box", code: "", game: "ワンピースカード", language: "ja", name, set_code: setCode, card_number: "", features: "",
      cert_number: "", grade: "", box_type: type, shrink: true, title_ja: "",
    });
    found[setCode] = pickExistingBox(rows, setCode, type, title);
  }
  // admin につなぐ設定なのにおちゃのこで探した = admin がまだこの口を持っていない（admin #89 の前）
  return NextResponse.json({ found, source, adminWaiting: adminReady() && source === "ochanoko", imported: rows.length > 0 });
}
