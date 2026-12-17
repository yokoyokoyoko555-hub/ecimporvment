import { NextResponse } from "next/server";
import { shopifyReady } from "@/lib/shopify-api";
import { enqueueSort, productRefFromWebhook, validWebhook } from "@/lib/shopify-sort";

// Shopify からの知らせ（在庫が変わった・商品ができた）。ログインの代わりに署名を確かめる。
// すぐ 200 を返し、並べ替えは少しためてから裏で行う（lib/shopify-sort.ts）
export async function POST(request: Request) {
  const raw = await request.text();
  if (!shopifyReady() || !validWebhook(raw, request.headers.get("x-shopify-hmac-sha256"))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const ref = productRefFromWebhook(request.headers.get("x-shopify-topic") || "", JSON.parse(raw));
    if (ref) enqueueSort(ref);
  } catch {
    // 読めない知らせは捨てる（毎晩の並べ直しで直る）
  }
  return NextResponse.json({ ok: true });
}
