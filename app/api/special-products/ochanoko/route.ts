import { NextResponse } from "next/server";
import JSZip from "jszip";
import { z } from "zod";
import { csvLine, ochanokoHeaders } from "@/lib/csv";
import { pool, query } from "@/lib/db";
import { toJpeg } from "@/lib/product-images";
import { ONEPIECE_SETS } from "@/lib/onepiece-sets";
import { officialSetNames } from "@/lib/onepiece-products";
import { isNumberedType, ochanokoCategory, ochanokoImageNames, subcategorySetCode, toOchanokoValues } from "@/lib/special-products";
import { existingDescriptions, fail, listSpecialProducts } from "@/lib/special-products-db";

// PSA・未開封品のおちゃのこ用（任意）。part=csv で商品CSV、part=images で画像管理に入れる写真のZIP。
// 写真の名前はどちらも ochanokoImageNames で決めるので、別々に取っても合う
const schema = z.object({
  ids: z.array(z.string().regex(/^\d{1,18}$/)).min(1, "商品を選んでください").max(5000),
  part: z.enum(["csv", "images"]),
});

// CardFlow が保存している写真（PSA のぼかした写真・未開封品の写真）は、DB から直接読む
const OWN_IMAGE = /\/api\/(psa-images|product-images)\/([0-9a-f]{32})\.jpg$/;

async function loadImage(url: string) {
  const own = url.match(OWN_IMAGE);
  if (own) {
    const table = own[1] === "psa-images" ? "psa_images" : "product_images";
    const row = (await query<{ data: Buffer }>(`SELECT data FROM ${table} WHERE id=$1`, [own[2]])).rows[0];
    if (!row) throw new Error("保存した写真が見つかりません");
    return row.data;
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return toJpeg(Buffer.from(await response.arrayBuffer()));
}

export async function POST(request: Request) {
  if (!pool) return fail("データベースが接続されていません", 503);
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message || "入力内容を確認してください", 400);
  const { ids, part } = parsed.data;
  const products = (await listSpecialProducts(ids)).reverse();
  if (products.length !== new Set(ids).size) return fail("消された商品が入っています。画面を読み込み直してください", 409);
  const unknown = products.find((product) => !ochanokoCategory(product));
  if (unknown) return fail(`${unknown.code} はおちゃのこのカテゴリが決まっていません（スリーブ・デッキ販売・プレイマットはまだ書き出せません。ほかの種類なら選び直してください）`, 400);

  if (part === "csv") {
    const headers = ochanokoHeaders();
    // 一覧にない新しい弾は、公式サイトの商品名から日本語の名前を取る
    const missing = products.filter((product) => product.game === "ワンピースカード")
      .map(subcategorySetCode).filter((code) => code && !ONEPIECE_SETS[code]);
    const officialNames = await officialSetNames(missing);
    // スリーブ・プレイマット・デッキ販売の説明は、同じ種類の既存の商品と同じにする
    const numbered = products.map((product) => product.box_type).filter(isNumberedType);
    const existing = numbered.length ? await existingDescriptions(numbered) : {};
    const noDescription = products.find((product) => isNumberedType(product.box_type) && !existing[product.box_type]);
    if (noDescription) return fail(`${noDescription.code} と同じ種類の既存の商品の説明が見つかりません。設定で、おちゃのこの最新版CSVを取り込んでください`, 400);
    const rows = products.map((product) => {
      const values = toOchanokoValues(product, officialNames, existing);
      return csvLine(headers.map((header) => values[header] ?? ""));
    });
    return new NextResponse(Buffer.from(`﻿${[csvLine(headers), ...rows].join("\r\n")}\r\n`, "utf8"), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "no-store" },
    });
  }

  const zip = new JSZip();
  const failed: string[] = [];
  for (const product of products) {
    for (const image of ochanokoImageNames(product).filter((item) => item.upload)) {
      try {
        zip.file(image.name, await loadImage(image.url));
      } catch (error) {
        console.warn("おちゃのこ用の写真を取れません", product.id, error);
        failed.push(`${image.name}（${product.kind === "psa" ? "PSA" : product.code}）`);
      }
    }
  }
  if (!Object.keys(zip.files).length && !failed.length) return new NextResponse(null, { status: 204 });
  if (failed.length) zip.file("取れなかった写真.txt", failed.join("\r\n"));
  const data = await zip.generateAsync({ type: "uint8array", compression: "STORE" });
  return new NextResponse(Buffer.from(data), {
    headers: { "Content-Type": "application/zip", "Cache-Control": "no-store", "X-Failed-Images": String(failed.length) },
  });
}
