import { pool } from "@/lib/db";
import type { Edit, Kind } from "@/lib/shopify-csv";
import { ShopifyConverter } from "./shopify-converter";
import { shopifyReady } from "@/lib/shopify-api";
import "./shopify.css";

export const dynamic = "force-dynamic";

export default async function Page() {
  const words: Record<string, string> = {};
  const edits: Record<string, Edit> = {};
  if (pool) {
    const result = await pool.query<{ ja: string; en: string }>("SELECT ja,en FROM shopify_translations ORDER BY ja");
    for (const row of result.rows) words[row.ja] = row.en;
    const saved = await pool.query<{
      key: string; ja: string; title: string | null; kind: Kind | null; include: boolean | null; confirmed: string[];
    }>("SELECT key,ja,title,kind,include,confirmed FROM shopify_product_edits");
    for (const { key, ja, title, kind, include, confirmed } of saved.rows)
      edits[key] = { ja, title: title ?? undefined, kind: kind ?? undefined, include: include ?? undefined, confirmed };
  }
  return (
    <>
      <header className="topline">
        <div>
          <div className="eyebrow">Shopify</div>
          <h1>海外EC（Shopify）</h1>
          <p className="subtitle">
            おちゃのこの商品CSVを英語の商品にして、Shopifyに登録します（CSVにして書き出すこともできます）。
          </p>
        </div>
      </header>
      <ShopifyConverter initialWords={words} initialEdits={edits} shopifyReady={shopifyReady()} />
    </>
  );
}
