import { pool, query } from "@/lib/db";
import { listSpecialProducts } from "@/lib/special-products-db";
import { SpecialProducts } from "./special-products";
import "../shopify/shopify.css";
import "./special-products.css";

export const dynamic = "force-dynamic";

export default async function Page() {
  const words: Record<string, string> = {};
  if (pool)
    for (const row of (await query<{ ja: string; en: string }>("SELECT ja,en FROM shopify_translations")).rows) words[row.ja] = row.en;
  return (
    <>
      <header className="topline">
        <div>
          <div className="eyebrow">PSA / Sealed</div>
          <h1>PSA・未開封BOX</h1>
          <p className="subtitle">おちゃのこに出さない商品を登録して、スマレジ用とShopify用のCSVを同じ商品コードで作ります。</p>
        </div>
      </header>
      <SpecialProducts initial={pool ? await listSpecialProducts() : []} words={words} psaReady={Boolean(process.env.PSA_API_TOKEN?.trim())} />
    </>
  );
}
