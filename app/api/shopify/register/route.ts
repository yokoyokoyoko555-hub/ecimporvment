import { NextResponse } from "next/server";
import { z } from "zod";
import { registerShopifyProduct, ShopifyApiError, shopifyReady } from "@/lib/shopify-api";
import { pickShopifySettings, type ShopifyItem } from "@/lib/shopify-csv";
import { shopifyRegisterItemSchema } from "@/lib/shopify-register";

// 「海外EC（Shopify）」の画面から、シングルなどを Shopify に直接登録する（CSV の代わり）。画面から数件ずつ呼ぶ。
// 作るのは画面で変換した形そのまま。同じ SKU の商品がもうあれば作らない。在庫は 0 で作り、在庫と価格は、あとで admin の「Shopify 連携」が合わせる
// （0円の商品も作るので、在庫を入れて作ると 0円で売れてしまう。admin の自動作成と同じ）
const schema = z.object({
  items: z.array(shopifyRegisterItemSchema).min(1, "商品を選んでください").max(10),
  settings: z.unknown(),
});

export async function POST(request: Request) {
  if (!shopifyReady()) return NextResponse.json({ error: "Shopifyの鍵（SHOPIFY_SHOP など）が設定されていません" }, { status: 503 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || "入力内容を確認してください" }, { status: 400 });
  const settings = pickShopifySettings(parsed.data.settings);

  const results = [];
  for (const input of parsed.data.items) {
    try {
      const done = await registerShopifyProduct({ ...input, qty: 0 } as unknown as ShopifyItem, settings);
      results.push({
        code: input.code, ok: true, result: done.result, published: done.published,
        message: done.result === "exists" ? "Shopifyにもうあるので、作りませんでした" : done.published ? "" : `オンラインストアに出せませんでした（${done.note}）`,
      });
    } catch (error) {
      console.error("Shopifyへの登録に失敗", input.code, error);
      results.push({ code: input.code, ok: false, message: error instanceof ShopifyApiError ? error.message : "Shopifyに登録できませんでした" });
    }
  }
  return NextResponse.json({ results });
}
