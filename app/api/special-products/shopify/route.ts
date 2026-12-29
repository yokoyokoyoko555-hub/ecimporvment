import { NextResponse } from "next/server";
import { z } from "zod";
import { pool, query } from "@/lib/db";
import { registerShopifyProduct, ShopifyApiError, shopifyReady } from "@/lib/shopify-api";
import { pickShopifySettings } from "@/lib/shopify-csv";
import { toShopifyItem } from "@/lib/special-products";
import { existingProductBlock, fail, listSpecialProducts } from "@/lib/special-products-db";

// PSA・未開封品を Shopify に直接登録する（CSV と税関用 CSV の代わり）。画面から数件ずつ呼ぶ
const schema = z.object({
  ids: z.array(z.string().regex(/^\d{1,18}$/)).min(1, "商品を選んでください").max(10),
  settings: z.unknown(),
});

export async function POST(request: Request) {
  if (!pool) return fail("データベースが接続されていません", 503);
  if (!shopifyReady()) return fail("Shopifyの鍵（SHOPIFY_SHOP など）が設定されていません", 503);
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message || "入力内容を確認してください", 400);
  const settings = pickShopifySettings(parsed.data.settings);
  const words: Record<string, string> = {};
  for (const row of (await query<{ ja: string; en: string }>("SELECT ja,en FROM shopify_translations")).rows) words[row.ja] = row.en;

  const products = await listSpecialProducts(parsed.data.ids);
  // 既存の商品につなぐ商品は admin を通して出す（admin の在庫・価格が Shopify に送られるように）
  const blocked = existingProductBlock(products);
  if (blocked) return blocked;
  const results = [];
  for (const product of products) {
    const item = toShopifyItem(product, settings, words);
    if (!item.include || !item.canInclude) {
      results.push({ id: product.id, code: product.code, ok: false, message: `登録できません（${item.skip || item.warnings.join("、") || "確認が必要"}）` });
      continue;
    }
    try {
      const done = await registerShopifyProduct(item, settings);
      // オンラインストアに出せなかったときは「登録済み」にしない（「未登録だけ」に残して、もう一度押せるようにする）
      if (done.published) await query("UPDATE special_products SET shopify_exported_at=now() WHERE id=$1", [product.id]);
      results.push({
        id: product.id, code: product.code, ok: true, result: done.result, published: done.published,
        message: done.result === "exists" ? "Shopifyにもうあるので、作りませんでした" : done.published ? "" : `オンラインストアに出せませんでした（${done.note}）`,
      });
    } catch (error) {
      console.error("Shopifyへの登録に失敗", product.id, error);
      results.push({ id: product.id, code: product.code, ok: false, message: error instanceof ShopifyApiError ? error.message : "Shopifyに登録できませんでした" });
    }
  }
  return NextResponse.json({ results });
}
