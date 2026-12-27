import { listBatches } from "@/lib/repository";
import { aiConfig } from "@/lib/banner-ai";
import { shopifyReady } from "@/lib/shopify-api";
import { BannerMaker } from "./banner-maker";
import { ShopifyHomeRows } from "./shopify-home-rows";
import "./banners.css";

export const dynamic = "force-dynamic";

// バナーを作る（新弾ブースター・新スターターの発売、YouTube の告知。おちゃのこ 1080×420・Shopify 2160×840）
export default async function BannersPage({ searchParams }: { searchParams: Promise<{ batch?: string }> }) {
  const batches = (await listBatches(100)).filter((batch) => batch.card_count > 0);
  const selected = (await searchParams).batch;
  return <>
    <header className="topline">
      <div>
        <div className="eyebrow">Banner</div>
        <h1>バナー</h1>
        <p className="subtitle">新弾ブースター・新スターターの発売と、YouTube の告知のバナーを作ります。キービジュアル・弾の公式ロゴ・パッケージを入れて「AIで絵を作る」を押すと、店のロゴも合わせて AI がバナー全体を作ります。発売日の札だけはこの画面が文字で重ねます。おちゃのこ用と Shopify 用（英語）を JPG で保存でき、Shopify 用はそのまま店のトップのスライドに差し替えられます。</p>
      </div>
    </header>
    <BannerMaker
      batches={batches.map((batch) => ({ id: batch.id, label: `${batch.set_name}${batch.set_code ? `（${batch.set_code}）` : ""}`, cardCount: batch.card_count }))}
      initialBatch={batches.some((batch) => batch.id === selected) ? selected! : batches[0]?.id ?? ""}
      ai={{ ready: aiConfig().ready, model: aiConfig().model }}
      shopifyReady={shopifyReady()}
    />
    <ShopifyHomeRows ready={shopifyReady()} />
  </>;
}
