import { NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { isNumberedType } from "@/lib/special-products";
import { fail, nextCode } from "@/lib/special-products-db";

// スリーブ・プレイマット・デッキ販売の次の商品コード（?type=sleeve など）。登録の画面で、商品コードの欄に入れる
export async function GET(request: Request) {
  if (!pool) return fail("データベースが接続されていません", 503);
  const type = new URL(request.url).searchParams.get("type") ?? "";
  if (!isNumberedType(type)) return fail("続き番号の種類ではありません", 400);
  try {
    return NextResponse.json({ code: await nextCode(type) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error(error);
    return fail("次の商品コードを取れませんでした", 500);
  }
}
