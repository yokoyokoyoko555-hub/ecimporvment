import { NextResponse } from "next/server";
import { AdminApiError, adminReady } from "@/lib/admin-api";
import { pool } from "@/lib/db";
import {
  englishPlaymatName, englishSupplyName, mainImages, parseDesigns, singleRow, sleeveRows, supplyKey, supplyType, toMatch, type SupplyRow,
} from "@/lib/official-others";
import { fetchText, officialProducts, parseProductImages } from "@/lib/onepiece-products";
import { imageUrl, importOfficialImage } from "@/lib/product-images";
import { publicOrigin } from "@/lib/public-origin";
import { imageUrl as ochanokoImageUrl } from "@/lib/shopify-csv";
import { existingSupplyRows, fail, listSpecialProducts, nextSupplyCode } from "@/lib/special-products-db";

// 公式サイトの「その他」のうち、スリーブ・プレイマット・カードコレクション（2026-12-30）。店の商品は読むだけ
//   指定なし         … 一覧
//   ?url=…&title=…  … その商品を絵柄ごとの行にして返す（店の商品・写真・英語の名前・新しい商品のコード）
export async function GET(request: Request) {
  if (!pool) return fail("データベースが接続されていません", 503);
  const params = new URL(request.url).searchParams;
  const url = params.get("url");
  try {
    const listed = (await officialProducts()).flatMap((product) => {
      const type = supplyType(product);
      return type ? [{ ...product, title: product.title.replace(/\s+/g, " "), type }] : [];
    });
    if (!url) {
      return NextResponse.json({
        products: listed.map(({ title, url: page, type, thumbnail, releaseDate, msrp }) => ({ title, url: page, type, thumbnail, release_date: releaseDate, msrp })),
      });
    }
    // 一覧にある商品のページだけを開く
    const product = listed.find((item) => item.url === url && item.title === params.get("title"));
    if (!product) return fail("公式サイトの一覧にない商品です。一覧を開き直してください", 404);
    const { rows: shop, adminReadable } = await existingSupplyRows(product.type);
    if (product.type === "file" && !adminReadable) {
      return fail(adminReady()
        ? "カードコレクション（FILE）は admin にだけあるので、admin #89 のデプロイのあとに取得してください"
        : "カードコレクション（FILE）は admin につながっていないと取得できません", 409);
    }
    const html = await fetchText(product.url);
    const titles = listed.filter((item) => item.type === "sleeve").map((item) => item.title);
    const rows: SupplyRow[] = product.type === "sleeve"
      ? sleeveRows(product.title, titles, parseDesigns(html, product.title, product.url), shop)
      : [singleRow(product.type, product.title, shop)];
    const pageImages = product.type === "sleeve" ? [] : mainImages(html, product.url, parseProductImages(html, product.url), product.thumbnail);
    if (!pageImages.length && product.type !== "sleeve" && product.thumbnail) pageImages.push(product.thumbnail);

    const known = await listSpecialProducts();
    const origin = publicOrigin(request);
    const out = [];
    for (const row of rows) {
      const { note } = row;
      let photoError = "";
      const images: string[] = [];
      // 前から売っている商品は店の写真、なければ公式の写真（絵柄ごとの写真だけ。全種類が写った写真は使わない）
      if (row.existing?.image) images.push(ochanokoImageUrl(row.existing.image));
      else for (const source of row.image ? [row.image] : pageImages) {
        try {
          images.push(imageUrl(origin, await importOfficialImage(source)));
        } catch (error) {
          photoError = error instanceof Error ? error.message : "写真を取れませんでした";
        }
      }
      const shopName = row.existing?.product_name ?? "";
      out.push({
        name: row.name, images, note: [note, photoError].filter(Boolean).join(" / "),
        name_en: product.type === "playmat" && shopName ? englishPlaymatName(product.title, shopName) : englishSupplyName(product.type, shopName || row.name),
        existing: row.existing ? toMatch(row.existing) : null, candidates: row.candidates.map(toMatch),
        // 店の商品は商品コードで、前にここで作った新しい商品は名前で見つける（取り直しても二重に作らないように）
        registered: known.find((item) => (row.existing
          ? item.code.toUpperCase() === row.existing.product_code?.trim().toUpperCase()
          : item.box_type === product.type && supplyKey(item.name) === supplyKey(row.name))) ?? null,
      });
    }
    return NextResponse.json({ type: product.type, rows: out, next: await nextSupplyCode(product.type, shop), adminWaiting: adminReady() && !adminReadable });
  } catch (error) {
    if (error instanceof AdminApiError) return fail(`admin の商品を読めませんでした（${error.message}）`, 502);
    console.error(error);
    return fail("公式サイトを読めませんでした。少し待ってからもう一度押してください", 502);
  }
}
