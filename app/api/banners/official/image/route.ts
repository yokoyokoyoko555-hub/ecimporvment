import { NextResponse } from "next/server";
import { relayImage } from "@/lib/banner-image";
import { officialImageUrl } from "@/lib/onepiece-products";

// バナーの画面: ワンピースカード公式の写真（キービジュアル・ロゴ・パッケージ）を中継する。公式サイトの写真の置き場所だけ通す
export async function GET(request: Request) {
  const src = officialImageUrl(new URL(request.url).searchParams.get("src") ?? "");
  if (!src) return NextResponse.json({ error: "公式サイトの写真ではありません" }, { status: 400 });
  return relayImage(src);
}
