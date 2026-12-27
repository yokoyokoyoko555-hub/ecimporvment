import { listBatches } from "@/lib/repository";
import { aiConfig } from "@/lib/banner-ai";
import { groupBannerBatches } from "@/lib/banner";
import { shopifyReady } from "@/lib/shopify-api";
import { BannerMaker } from "./banner-maker";
import { ShopifyHomeRows } from "./shopify-home-rows";
import "./banners.css";

export const dynamic = "force-dynamic";

// バナーを作る（新弾ブースター・新スターターの発売、YouTube の告知。おちゃのこ 1080×420・Shopify 2160×840）
export default async function BannersPage({ searchParams }: { searchParams: Promise<{ batch?: string }> }) {
  // 取込は全部出す（タイトル→弾で選ぶので、多くても探せる）
  const titles = groupBannerBatches((await listBatches(5000)).filter((batch) => batch.card_count > 0));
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
      titles={titles}
      initialBatch={titles.some((title) => title.batches.some((batch) => batch.id === selected)) ? selected! : titles[0]?.batches[0]?.id ?? ""}
      ai={{ ready: aiConfig().ready, model: aiConfig().model }}
      shopifyReady={shopifyReady()}
    />
    <ShopifyHomeRows ready={shopifyReady()} />
  </>;
}
