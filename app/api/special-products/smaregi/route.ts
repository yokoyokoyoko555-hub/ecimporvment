import { NextResponse } from "next/server";
import iconv from "iconv-lite";
import { z } from "zod";
import { pool } from "@/lib/db";
import { buildSmaregiCsv } from "@/lib/ochanoko-smaregi";
import { toSmaregiRow } from "@/lib/special-products";
import { fail, listSpecialProducts } from "@/lib/special-products-db";

const department = z.string().trim().regex(/^\d{0,10}$/, "スマレジの部門IDは数字で入力してください");
const schema = z.object({
  ids: z.array(z.string().regex(/^\d{1,18}$/)).min(1, "商品を選んでください").max(5000),
  departments: z.object({ psa: department, box: department }),
});

export async function POST(request: Request) {
  if (!pool) return fail("データベースが接続されていません", 503);
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message || "入力内容を確認してください", 400);
  const { ids, departments } = parsed.data;
  const products = (await listSpecialProducts(ids)).reverse();
  if (products.length !== new Set(ids).size) return fail("消された商品が入っています。画面を読み込み直してください", 409);
  const rows: string[][] = [];
  for (const product of products) {
    if (!departments[product.kind])
      return fail(`スマレジの部門ID（${product.kind === "psa" ? "PSA" : "BOX"}）を入力してください`, 400);
    const row = toSmaregiRow(product, departments[product.kind]);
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
