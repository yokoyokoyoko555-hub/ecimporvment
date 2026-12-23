import { NextResponse } from "next/server";
import {
  findOfficialProduct, officialPageUrl, officialProductByUrl, officialProducts, searchProducts, type OfficialCategory,
} from "@/lib/onepiece-products";
import { imageUrl, importOfficialImage } from "@/lib/product-images";
import { publicOrigin } from "@/lib/public-origin";
import { fail } from "@/lib/special-products-db";

const CATEGORIES = new Set<OfficialCategory>(["boosters", "decks", "others"]);

// ワンピースカードの未開封品を公式サイトから探す
//   ?code=OP-18          … 弾のコードで探し、写真を取り込んで返す
//   ?url=商品ページの URL … 貼り付けた商品ページから取り、写真を取り込んで返す
//   ?q=スリーブ 17&cat=others … 言葉で探して候補を返す（写真は取り込まない）
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const code = params.get("code")?.trim() ?? "";
  const url = params.get("url")?.trim() ?? "";
  const words = params.get("q")?.trim() ?? "";
  try {
    if (words) {
      if (officialPageUrl(words)) return detail(request, await officialProductByUrl(words), "貼り付けた商品ページ");
      const categories = (params.get("cat") ?? "").split(",").filter((value): value is OfficialCategory => CATEGORIES.has(value as OfficialCategory));
      const found = searchProducts(await officialProducts(), words, categories);
      return NextResponse.json({
        candidates: found.map((product) => ({ title: product.title, url: product.url, thumbnail: product.thumbnail, release_date: product.releaseDate, msrp: product.msrp })),
      });
    }
    if (url) {
      if (!officialPageUrl(url)) return fail("公式サイト（https://www.onepiece-cardgame.com/products/…）の商品ページの URL を貼ってください", 400);
      return detail(request, await officialProductByUrl(url), "この商品ページ");
    }
    if (!code) return fail("弾のコードか、探す言葉を入力してください", 400);
    return detail(request, await findOfficialProduct(code), `「${code}」`);
  } catch (error) {
    console.error(error);
    return fail("公式サイトを読めませんでした。少し待ってからもう一度押すか、写真をアップロードしてください", 502);
  }
}

async function detail(request: Request, product: Awaited<ReturnType<typeof findOfficialProduct>>, label: string) {
  if (!product) return fail(`公式サイトに${label}の商品が見つかりませんでした。写真はアップロードしてください`, 404);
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
    title: product.title, code: product.code, name: product.name, url: product.url, release_date: product.releaseDate, msrp: product.msrp, urls,
    warning: errors.length ? `写真を${errors.length}枚取り込めませんでした（${errors[0]}）` : urls.length ? null : "公式サイトに写真がありませんでした。写真はアップロードしてください",
  });
}
