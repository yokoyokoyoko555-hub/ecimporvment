import { NextResponse } from "next/server";
import { officialBannerImages } from "@/lib/onepiece-products";

// バナーの画面: ワンピースカード公式の商品ページ（URL か弾のコード）から、キービジュアル・弾のロゴ・パッケージの写真の場所と発売日を返す。
// 写真そのものは ./image で中継する（よそのサイトの写真は canvas から書き出せないため）
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const url = params.get("url")?.trim().slice(0, 500) ?? "";
  const code = params.get("code")?.trim().slice(0, 40) ?? "";
  if (!url && !code) return NextResponse.json({ error: "公式サイトの商品ページの URL を入れてください" }, { status: 400 });
  try {
    const found = await officialBannerImages(url ? { url } : { code });
    if (!found)
      return NextResponse.json(
        {
          error: url
            ? "ワンピースカード公式の商品ページの URL を入れてください（https://www.onepiece-cardgame.com/products/… の .html）"
            : `公式サイトに「${code}」の商品が見つかりませんでした。商品ページの URL を入れてください`,
        },
        { status: 404 },
      );
    return NextResponse.json(found);
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "公式サイトを読めませんでした" }, { status: 502 });
  }
}
