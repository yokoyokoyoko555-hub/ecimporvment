import { NextResponse } from "next/server";
import iconv from "iconv-lite";
import { z } from "zod";
import { pool } from "@/lib/db";
import { buildSmaregiCsv } from "@/lib/ochanoko-smaregi";
import { smaregiDepartment, toSmaregiRow } from "@/lib/special-products";
import { existingProductBlock, fail, listSpecialProducts } from "@/lib/special-products-db";

const schema = z.object({
  ids: z.array(z.string().regex(/^\d{1,18}$/)).min(1, "商品を選んでください").max(5000),
});

export async function POST(request: Request) {
  if (!pool) return fail("データベースが接続されていません", 503);
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message || "入力内容を確認してください", 400);
  const { ids } = parsed.data;
  const products = (await listSpecialProducts(ids)).reverse();
  if (products.length !== new Set(ids).size) return fail("消された商品が入っています。画面を読み込み直してください", 409);
  const blocked = existingProductBlock(products);
  if (blocked) return blocked;
  const rows: string[][] = [];
  for (const product of products) {
    // 部門IDは種類で決まる（lib/special-products.ts）。種類が今はない古い商品は止める
    if (!smaregiDepartment(product)) return fail(`${product.code} の種類を選び直してください（スマレジの部門IDが決まりません）`, 400);
    const row = toSmaregiRow(product);
    // 文字化けしたまま登録しないように、スマレジの文字コードにない文字はここで止める
    const broken = [...row[3]].filter((char) => iconv.decode(iconv.encode(char, "cp932"), "cp932") !== char);
    if (broken.length)
      return fail(`${product.code} の商品名に、スマレジで使えない文字（${[...new Set(broken)].join(" ")}）があります`, 422);
    rows.push(row);
  }
  return new NextResponse(new Uint8Array(iconv.encode(buildSmaregiCsv(rows), "cp932")).buffer, {
    headers: { "Content-Type": "text/csv; charset=Shift_JIS", "Cache-Control": "no-store" },
  });
}
