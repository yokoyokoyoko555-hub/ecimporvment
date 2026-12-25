import { pool, query } from "@/lib/db";
import { LEGACY_BOX_TYPES, SEALED_SECTIONS, type SealedSection } from "@/lib/special-products";
import { listSpecialProducts } from "@/lib/special-products-db";
import { adminReady } from "@/lib/admin-api";
import { shopifyReady } from "@/lib/shopify-api";
import { SpecialProducts } from "./special-products";
import "../shopify/shopify.css";
import "./special-products.css";

/** 「PSA」と「未開封品」（BOX・カートン・ファイル・スリーブ・デッキ販売・プレイマット）の画面。どれも同じ表（special_products）を使う */
export async function SpecialPage({ kind, section = "sealed" }: { kind: "psa" | "box"; section?: SealedSection }) {
  const types: readonly string[] = [...SEALED_SECTIONS[section].types, ...LEGACY_BOX_TYPES];
  const words: Record<string, string> = {};
  if (pool)
    for (const row of (await query<{ ja: string; en: string }>("SELECT ja,en FROM shopify_translations")).rows) words[row.ja] = row.en;
  const products = pool ? (await listSpecialProducts()).filter((product) => product.kind === kind && (kind === "psa" || types.includes(product.box_type))) : [];
  const isPsa = kind === "psa";
  return (
    <>
      <header className="topline">
        <div>
          <div className="eyebrow">{isPsa ? "PSA" : "Sealed"}</div>
          <h1>{isPsa ? "PSA鑑定品" : SEALED_SECTIONS[section].title}</h1>
        </div>
      </header>
      <SpecialProducts key={`${kind}-${section}`} kind={kind} boxTypes={SEALED_SECTIONS[section].types} initial={products} words={words} psaReady={Boolean(process.env.PSA_API_TOKEN?.trim())} shopifyReady={shopifyReady()} adminReady={adminReady()} />
    </>
  );
}
