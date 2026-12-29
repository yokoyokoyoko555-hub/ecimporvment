import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { japaneseTitle, lookupNames, MAX_SET_LIST, normalizeSetCode, pickExistingBox, type ExistingBoxMatch } from "@/lib/special-products";
import { existingSealedRows, fail } from "@/lib/special-products-db";

// まとめて取得（2026-12-29）: 弾の BOX・カートンが、おちゃのこの既存の商品（取り込んだ最新版CSV）にあるか探す。読むだけ
//   ?type=box|case&codes=OP-01,OP-02 … 弾ごとに、見つかった商品（商品コード・名前・価格）か、決まらないときの候補を返す
export async function GET(request: Request) {
  if (!pool) return fail("データベースが接続されていません", 503);
  const params = new URL(request.url).searchParams;
  const type = params.get("type");
  if (type !== "box" && type !== "case") return fail("種類は BOX かカートンにしてください", 400);
  const codes = [...new Set((params.get("codes") ?? "").split(",").map((code) => normalizeSetCode(code.trim())).filter(Boolean))];
  if (!codes.length || codes.length > MAX_SET_LIST) return fail(`弾のコードを1〜${MAX_SET_LIST}個入れてください`, 400);
  const rows = await existingSealedRows();
  const found: Record<string, { match: ExistingBoxMatch | null; candidates: ExistingBoxMatch[] }> = {};
  for (const setCode of codes) {
    const name = lookupNames("ワンピースカード", "box", setCode)?.[0] ?? "";
    const title = japaneseTitle({
      kind: "box", code: "", game: "ワンピースカード", language: "ja", name, set_code: setCode, card_number: "", features: "",
      cert_number: "", grade: "", box_type: type, shrink: true, title_ja: "",
    });
    found[setCode] = pickExistingBox(rows, setCode, type, title);
  }
  return NextResponse.json({ found, imported: rows.length > 0 });
}
