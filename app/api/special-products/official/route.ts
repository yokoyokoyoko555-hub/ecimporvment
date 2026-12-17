import { NextResponse } from "next/server";
import { findOfficialProduct } from "@/lib/onepiece-products";
import { imageUrl, importOfficialImage } from "@/lib/product-images";
import { publicOrigin } from "@/lib/public-origin";
import { fail } from "@/lib/special-products-db";

// ワンピースカードの未開封品を、弾のコード（例: OP-18）で公式サイトから探す。写真は取り込んで公開の URL にする
export async function GET(request: Request) {
  const code = new URL(request.url).searchParams.get("code")?.trim() ?? "";
  if (!code) return fail("弾のコードを入力してください", 400);
  try {
    const product = await findOfficialProduct(code);
    if (!product) return fail(`公式サイトに「${code}」の商品が見つかりませんでした。写真はアップロードしてください`, 404);
    const origin = publicOrigin(request);
    const urls: string[] = [];
    const errors: string[] = [];
    for (const url of product.images) {
      try {
        urls.push(imageUrl(origin, await importOfficialImage(url)));
      } catch (error) {
        errors.push(error instanceof Error ? error.message : String(error));
      }
    }
    return NextResponse.json({
      title: product.title, name: product.name, url: product.url, release_date: product.releaseDate, msrp: product.msrp, urls,
      warning: errors.length ? `写真を${errors.length}枚取り込めませんでした（${errors[0]}）` : urls.length ? null : "公式サイトに写真がありませんでした。写真はアップロードしてください",
    });
  } catch (error) {
    console.error(error);
    return fail("公式サイトを読めませんでした。少し待ってからもう一度押すか、写真をアップロードしてください", 502);
  }
}
