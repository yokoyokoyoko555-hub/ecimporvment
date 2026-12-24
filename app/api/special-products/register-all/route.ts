import { NextResponse } from "next/server";
import { z } from "zod";
import { AdminApiError, adminReady, exportedFlags, registerProductsToAdmin, resultMessage, toAdminProduct, type AdminRegisterProduct } from "@/lib/admin-api";
import { currentUser } from "@/lib/auth";
import { pool, query } from "@/lib/db";
import { pickShopifySettings } from "@/lib/shopify-csv";
import { existingOchanokoFor, fail, listSpecialProducts } from "@/lib/special-products-db";

// PSA・未開封品を、admin を通して 1 回でスマレジ・admin・Shopify に登録する（スマレジ用CSV・CSV の取り込み・在庫の手入力・Shopify 連携のボタンの代わり）。画面から数件ずつ呼ぶ
const schema = z.object({
  ids: z.array(z.string().regex(/^\d{1,18}$/)).min(1, "商品を選んでください").max(5),
  settings: z.unknown(),
});

export async function POST(request: Request) {
  if (!pool) return fail("データベースが接続されていません", 503);
  if (!adminReady()) return fail("admin の接続先（ADMIN_API_URL）が設定されていません", 503);
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message || "入力内容を確認してください", 400);
  const settings = pickShopifySettings(parsed.data.settings);
  const words: Record<string, string> = {};
  for (const row of (await query<{ ja: string; en: string }>("SELECT ja,en FROM shopify_translations")).rows) words[row.ja] = row.en;

  const results: { id: string; code: string; ok: boolean; smaregi: boolean; shopify: boolean; message: string }[] = [];
  const send: { id: string; product: AdminRegisterProduct }[] = [];
  const products = await listSpecialProducts(parsed.data.ids);
  const existing = await existingOchanokoFor(products);
  for (const product of products) {
    const built = toAdminProduct(product, settings, words, existing);
    if (typeof built === "string") results.push({ id: product.id, code: product.code, ok: false, smaregi: false, shopify: false, message: built });
    else send.push({ id: product.id, product: built });
  }
  if (send.length) {
    try {
      const done = await registerProductsToAdmin(send.map((entry) => entry.product), (await currentUser())?.name || "CardFlow");
      for (const entry of send) {
        const result = done.find((row) => row.code === entry.product.code) ?? { code: entry.product.code, ok: false, error: "admin から結果が返りませんでした" };
        const flags = exportedFlags(result);
        if (flags.smaregi) await query("UPDATE special_products SET smaregi_exported_at=now() WHERE id=$1", [entry.id]);
        if (flags.shopify) await query("UPDATE special_products SET shopify_exported_at=now() WHERE id=$1", [entry.id]);
        const skip = !entry.product.shopify.register ? `Shopify には出していません（${entry.product.shopify.skip}）` : "";
        results.push({ id: entry.id, code: entry.product.code, ok: result.ok, ...flags, message: [resultMessage(result), skip].filter(Boolean).join(" / ") });
      }
    } catch (error) {
      console.error("admin への一括登録に失敗", error);
      const text = error instanceof AdminApiError ? error.message : "admin に登録できませんでした";
      for (const entry of send) results.push({ id: entry.id, code: entry.product.code, ok: false, smaregi: false, shopify: false, message: text });
    }
  }
  return NextResponse.json({ results });
}
