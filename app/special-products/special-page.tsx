import { pool, query } from "@/lib/db";
import { listSpecialProducts } from "@/lib/special-products-db";
import { SpecialProducts } from "./special-products";
import "../shopify/shopify.css";
import "./special-products.css";

/** 「PSA」と「未開封BOX」の画面。どちらも同じ表（special_products）を使う */
export async function SpecialPage({ kind }: { kind: "psa" | "box" }) {
  const words: Record<string, string> = {};
  if (pool)
    for (const row of (await query<{ ja: string; en: string }>("SELECT ja,en FROM shopify_translations")).rows) words[row.ja] = row.en;
  const products = pool ? (await listSpecialProducts()).filter((product) => product.kind === kind) : [];
  const isPsa = kind === "psa";
  return (
    <>
      <header className="topline">
        <div>
          <div className="eyebrow">{isPsa ? "PSA" : "Sealed"}</div>
          <h1>{isPsa ? "PSA鑑定品" : "未開封BOX"}</h1>
          <p className="subtitle">おちゃのこに出さない商品を登録して、スマレジ用とShopify用のCSVを同じ商品コードで作ります。</p>
        </div>
      </header>
      <SpecialProducts key={kind} kind={kind} initial={products} words={words} psaReady={Boolean(process.env.PSA_API_TOKEN?.trim())} />
    </>
  );
}
