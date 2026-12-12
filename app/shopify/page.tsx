import { pool } from "@/lib/db";
import { ShopifyConverter } from "./shopify-converter";
import "./shopify.css";

export const dynamic = "force-dynamic";

export default async function Page() {
  const words: Record<string, string> = {};
  if (pool) {
    const result = await pool.query<{ ja: string; en: string }>("SELECT ja,en FROM shopify_translations ORDER BY ja");
    for (const row of result.rows) words[row.ja] = row.en;
  }
  return (
    <>
      <header className="topline">
        <div>
          <div className="eyebrow">Shopify</div>
          <h1>海外EC（Shopify）</h1>
          <p className="subtitle">
            おちゃのこの商品CSVを、Shopifyに取り込める英語の商品CSVに変換します。
          </p>
        </div>
      </header>
      <ShopifyConverter initialWords={words} />
    </>
  );
}
