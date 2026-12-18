// サーバーが起きたときに1回動く（Next.js）。海外の店の一覧の並べ替え（知らせの登録と毎晩の並べ直し）を始める
// if の中に import を書く（Next.js の書き方）。早く return する形だと、開発サーバーが edge 用にも読み込んで node:crypto で止まる
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startShopifySortSchedule } = await import("./lib/shopify-sort");
    startShopifySortSchedule();
  }
}
