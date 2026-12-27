// バナーの画面の「Shopify のトップページの商品の段」で、出す一覧（コレクション）を選びやすく並べる（2026-12-28）。
// 名前の順だと弾がばらばらになるので: 特集 → ブースター（OP）→ エクストラ・プレミアム（EB・PRB）→ スタート（ST）→ そのほか。
// 弾は handle（op-18・st-37）で見分け、番号の新しい順。名前の先頭に弾のコードを出す。画面（ブラウザ）でも使うので、店とはやりとりしない

export type CollectionOption = { handle: string; title: string; count: number };
export type CollectionGroup = { label: string; items: (CollectionOption & { label: string })[] };

const SET = /^(op|eb|prb|st)-(\d{1,3})$/;
const FEATURED = ["sale", "sale-sec-and-below", "new-arrivals", "recommended"];
const GROUPS = [
  { label: "特集", test: (c: CollectionOption) => FEATURED.includes(c.handle) || c.title.startsWith("★") },
  { label: "ブースター（OP）", series: ["op"] },
  { label: "エクストラ・プレミアム（EB・PRB）", series: ["eb", "prb"] },
  { label: "スタートデッキ（ST）", series: ["st"] },
] as const;

/** 一覧を、まとまりごと・弾は新しい順に並べる。見出しの名前は「OP-18 The Dominance of God（240件）」の形 */
export function groupCollections(collections: CollectionOption[]): CollectionGroup[] {
  const groups: CollectionGroup[] = [...GROUPS.map((group) => ({ label: group.label, items: [] as CollectionGroup["items"] })), { label: "種類・レアなど", items: [] }];
  for (const collection of collections) {
    const set = collection.handle.match(SET);
    const at = GROUPS.findIndex((group) => ("test" in group ? group.test(collection) : !!set && (group.series as readonly string[]).includes(set[1])));
    const code = set ? `${set[1].toUpperCase()}-${set[2]}` : "";
    const name = code ? collection.title.replace(new RegExp(`\\s*${code}\\s*$`, "i"), "").trim() : collection.title;
    const label = `${code ? `${code} ` : ""}${name || collection.title}（${collection.count}件）`;
    groups[at >= 0 ? at : groups.length - 1].items.push({ ...collection, label });
  }
  const number = (handle: string) => Number(handle.match(SET)?.[2] ?? 0);
  const series = (handle: string) => handle.match(SET)?.[1] ?? "";
  // 特集は決めた順（★Special Price★ → SEC 以下 → 新着 → おすすめ）、ほかの ★ の一覧はそのあと
  const featured = (handle: string) => {
    const at = FEATURED.indexOf(handle);
    return at < 0 ? FEATURED.length : at;
  };
  for (const group of groups) {
    group.items.sort((a, b) => {
      const byFeatured = featured(a.handle) - featured(b.handle);
      if (byFeatured) return byFeatured;
      const [seriesA, seriesB] = [series(a.handle), series(b.handle)];
      if (seriesA && seriesA === seriesB) return number(b.handle) - number(a.handle);
      return seriesA.localeCompare(seriesB) || a.title.localeCompare(b.title, "en");
    });
  }
  return groups.filter((group) => group.items.length);
}
