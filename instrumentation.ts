// サーバーが起きたときに1回動く（Next.js）。海外の店の一覧の並べ替え（知らせの登録と毎晩の並べ直し）を始める
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startShopifySortSchedule } = await import("./lib/shopify-sort");
  startShopifySortSchedule();
}
