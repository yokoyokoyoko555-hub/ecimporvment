import { ONEPIECE_SETS } from "./onepiece-sets";
import { shopifyGraphql } from "./shopify-api";

// 新しい弾の Shopify の一覧（コレクション）と左メニューを自動で作る（2026-12-26 実装。ユーザーの依頼）。
// 商品のタグに弾のコード（OP-19・ST-39 など）があって、その一覧（handle は小文字の op-19）がまだなければ:
//   1. タグで集めるスマートコレクションを作り、手動並び（MANUAL）にしてオンラインストアに公開する
//   2. 左メニュー（categories）の種類のグループ（Booster Pack など）の「(All Items)」のすぐ下（新しい弾ほど上）に足す
// 種類の「全商品」の一覧（booster-pack など）は、商品に付く種類のタグ（Booster Pack など）でも集めているので、触らない。
// 並べ替えは、作ったあと shopify-sort の sortCollection が行う（呼ぶ側）。
// トップの段（OP-18・★SALE★）の入れ替えは自動にしない（ユーザーがテーマの「カスタマイズ」で替える）。
// SHOPIFY_SET_COLLECTIONS が on のときだけ店を変える。dry_run は作る予定を記録に出すだけ。それ以外は何もしない。
// binx-global の store/menus.json とは別に店のメニューを直接足すので、menus.py を動かす前に menus.json にも足すこと（README）。

/** 弾のコードの頭 → 左メニューのグループの名前と、その種類の「全商品」の一覧（メニューで弾のリンクを入れる位置の目印） */
export const SET_GROUPS = {
  OP: { menu: "Booster Pack", all: "booster-pack" },
  EB: { menu: "Extra Booster", all: "extra-booster" },
  PRB: { menu: "Premium Booster", all: "premium-booster" },
  ST: { menu: "Starter Deck", all: "starter-deck" },
} as const;
type Series = keyof typeof SET_GROUPS;

const SET_TAG = /^(OP|EB|PRB|ST)-(\d{2,3})$/;
/** 一度に作る一覧の数の上限（思っていない数を作らないように） */
export const MAX_NEW_PER_RUN = 3;
export const MENU_HANDLE = "categories";

export type SetCollectionsMode = "on" | "dry_run" | "off";
export function setCollectionsMode(env: Record<string, string | undefined> = process.env): SetCollectionsMode {
  const value = env.SHOPIFY_SET_COLLECTIONS?.trim().toLowerCase();
  return value === "on" || value === "dry_run" ? value : "off";
}

/** タグの中の弾のコード（OP-19 など）。大文字にそろえ、重ねない */
export function setTagsFrom(tags: readonly string[]): string[] {
  return [...new Set(tags.map((tag) => tag.trim().toUpperCase()).filter((tag) => SET_TAG.test(tag)))];
}

export function seriesOf(tag: string): Series | null {
  const match = tag.match(SET_TAG);
  return match ? (match[1] as Series) : null;
}

const numberOf = (tag: string) => Number(tag.match(SET_TAG)?.[2] ?? 0);

/** 一覧とメニューの名前: 英語の弾名＋コード（例: The Dominance of God OP-18）。英語名がわからなければコードだけ（あとで直してもらう） */
export function setTitle(tag: string): string {
  const english = ONEPIECE_SETS[tag]?.[1];
  return english ? `${english} ${tag}` : tag;
}

export type MenuItem = { id?: string; title: string; type: string; url: string | null; resourceId?: string | null; items: MenuItem[] };

/**
 * メニューに弾の一覧を足した形を返す。足せない（グループがない・もうある）ときは null。
 * グループの中の、同じ種類の弾のリンク（/collections/op-17 など）のうち、番号が小さいものの前に入れる（新しい弾ほど上）。
 * 弾のリンクがなければ「(All Items)」の下、それもなければグループの先頭
 */
export function addSetToMenu(items: MenuItem[], tag: string, title = setTitle(tag)): MenuItem[] | null {
  const series = seriesOf(tag);
  if (!series) return null;
  const url = `/collections/${tag.toLowerCase()}`;
  const has = (list: MenuItem[]): boolean => list.some((item) => item.url?.endsWith(url) || has(item.items));
  if (has(items)) return null;
  const groupIndex = items.findIndex((item) => item.title === SET_GROUPS[series].menu);
  if (groupIndex < 0) return null;
  const group = items[groupIndex];
  const handleOf = (item: MenuItem) => item.url?.split("/collections/")[1]?.split(/[?#]/)[0]?.toUpperCase() ?? "";
  const sameSeries = (item: MenuItem) => seriesOf(handleOf(item)) === series;
  let at = group.items.findIndex((item) => sameSeries(item) && numberOf(handleOf(item)) < numberOf(tag));
  if (at < 0) {
    const last = group.items.map(sameSeries).lastIndexOf(true);
    const all = group.items.findIndex((item) => handleOf(item) === SET_GROUPS[series].all.toUpperCase());
    at = last >= 0 ? last + 1 : all >= 0 ? all + 1 : 0;
  }
  const link: MenuItem = { title, type: "HTTP", url, items: [] };
  const children = [...group.items.slice(0, at), link, ...group.items.slice(at)];
  return items.map((item, index) => (index === groupIndex ? { ...item, items: children } : item));
}

/** menuUpdate に送る形（今ある項目は id を残す） */
export function menuInput(items: MenuItem[]): Record<string, unknown>[] {
  return items.map((item) => ({
    ...(item.id ? { id: item.id } : {}),
    title: item.title,
    type: item.type,
    ...(item.type === "HTTP" ? { url: item.url ?? "#" } : {}),
    ...(item.resourceId ? { resourceId: item.resourceId } : {}),
    items: menuInput(item.items),
  }));
}

// ---- 店とのやりとり ----

type UserErrors = { userErrors: { field?: string[]; message: string }[] };
function check(label: string, result: UserErrors) {
  if (result.userErrors.length) throw new Error(`${label}: ${result.userErrors.map((e) => e.message).join(" / ")}`);
}

/** 新しく作られた商品（なければ最近作られた 250 件）のタグにある弾のコード */
async function recentSetTags(productIds: string[]) {
  if (productIds.length) {
    const data = await shopifyGraphql<{ nodes: ({ tags?: string[] } | null)[] }>("query($ids:[ID!]!){nodes(ids:$ids){... on Product{tags}}}", { ids: productIds.slice(0, 100) });
    return setTagsFrom(data.nodes.flatMap((node) => node?.tags ?? []));
  }
  const data = await shopifyGraphql<{ products: { nodes: { tags: string[] }[] } }>(
    "query{products(first:250,sortKey:CREATED_AT,reverse:true){nodes{tags}}}",
  );
  return setTagsFrom(data.products.nodes.flatMap((node) => node.tags));
}

async function collectionExists(handle: string) {
  const data = await shopifyGraphql<{ collectionByHandle: { id: string } | null }>("query($h:String!){collectionByHandle(handle:$h){id}}", { h: handle });
  return Boolean(data.collectionByHandle);
}

async function onlineStorePublication() {
  const data = await shopifyGraphql<{ publications: { nodes: { id: string; name: string }[] } }>("query{publications(first:20){nodes{id name}}}");
  return data.publications.nodes.find((p) => p.name === "Online Store")?.id ?? null;
}

const MENU_QUERY = `query{menus(first:20){nodes{id handle title items{id title type url resourceId items{id title type url resourceId items{id title type url resourceId}}}}}}`;
type RawItem = { id: string; title: string; type: string; url: string | null; resourceId: string | null; items?: RawItem[] };
const toMenuItems = (items: RawItem[] = []): MenuItem[] => items.map((item) => ({ ...item, items: toMenuItems(item.items) }));

async function addToMenu(tag: string) {
  const data = await shopifyGraphql<{ menus: { nodes: { id: string; handle: string; title: string; items: RawItem[] }[] } }>(MENU_QUERY);
  const menu = data.menus.nodes.find((m) => m.handle === MENU_HANDLE);
  if (!menu) return "メニューがない";
  const next = addSetToMenu(toMenuItems(menu.items), tag);
  if (!next) return "メニューにもうある（か、グループがない）";
  const result = await shopifyGraphql<{ menuUpdate: UserErrors }>(
    "mutation($id:ID!,$t:String!,$i:[MenuItemUpdateInput!]!){menuUpdate(id:$id,title:$t,items:$i){userErrors{field message}}}",
    { id: menu.id, t: menu.title, i: menuInput(next) },
  );
  check("メニュー", result.menuUpdate);
  return "メニューに足した";
}

async function createSetCollection(tag: string, publicationId: string | null) {
  const created = await shopifyGraphql<{ collectionCreate: UserErrors & { collection: { id: string } | null } }>(
    "mutation($c:CollectionCreateInput!){collectionCreate(collection:$c){collection{id} userErrors{field message}}}",
    { c: collectionCreateInput(tag) },
  );
  check("一覧を作る", created.collectionCreate);
  const id = created.collectionCreate.collection!.id;
  if (publicationId) {
    const published = await shopifyGraphql<{ publishablePublish: UserErrors }>(
      "mutation($id:ID!,$p:[PublicationInput!]!){publishablePublish(id:$id,input:$p){userErrors{field message}}}",
      { id, p: [{ publicationId }] },
    );
    check("公開", published.publishablePublish);
  }
  return id;
}

/** 一覧を作る中身（API 2026-10 の形。binx-global の sort_products.py と同じ: タグで集める） */
export function collectionCreateInput(tag: string) {
  const title = setTitle(tag);
  return {
    title,
    handle: tag.toLowerCase(),
    sortOrder: "MANUAL",
    sources: [{ source: { title, inclusion: { matchType: "ALL", conditions: [{ productTag: { relation: "TAGGED_WITH", values: [tag], matchType: "ANY" } }] } } }],
  };
}

export type SetCollectionsResult = { mode: SetCollectionsMode; planned: string[]; created: { tag: string; id: string; notes: string[] }[]; skipped: string[] };

/**
 * 弾の一覧がまだない弾について、一覧・全商品の条件・メニューを作る。
 * productIds: PRODUCTS_CREATE の知らせで来た商品（なければ最近作られた商品を見る）。
 * sort: 作った一覧を並べる関数（shopify-sort の sortCollection。循環を避けるため呼ぶ側から渡す）
 */
export async function ensureSetCollections(
  options: { productIds?: string[]; sort?: (id: string) => Promise<number>; env?: Record<string, string | undefined> } = {},
): Promise<SetCollectionsResult> {
  const mode = setCollectionsMode(options.env);
  const result: SetCollectionsResult = { mode, planned: [], created: [], skipped: [] };
  if (mode === "off") return result;
  const tags = await recentSetTags(options.productIds ?? []);
  const missing: string[] = [];
  for (const tag of tags) if (!(await collectionExists(tag.toLowerCase()))) missing.push(tag);
  // 新しい弾から（番号の大きい順）。多すぎるときは止める
  missing.sort((a, b) => numberOf(b) - numberOf(a));
  result.planned = missing.slice(0, MAX_NEW_PER_RUN).map((tag) => `${tag}（${setTitle(tag)}）`);
  result.skipped = missing.slice(MAX_NEW_PER_RUN).map((tag) => `${tag}: 一度に ${MAX_NEW_PER_RUN} 個までなので次の回に`);
  if (mode === "dry_run" || !missing.length) return result;
  const publicationId = await onlineStorePublication();
  for (const tag of missing.slice(0, MAX_NEW_PER_RUN)) {
    const id = await createSetCollection(tag, publicationId);
    const notes = [publicationId ? "公開した" : "オンラインストアが見つからず公開していない"];
    try {
      notes.push(await addToMenu(tag));
    } catch (error) {
      notes.push(`メニューに足せなかった: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (options.sort) {
      // スマートコレクションに商品が集まるのを少し待ってから並べる（集まりきらなくても毎晩の並べ直しで直る）
      await new Promise((resolve) => setTimeout(resolve, 5_000));
      try {
        notes.push(`並べ替え ${await options.sort(id)} 件`);
      } catch (error) {
        notes.push(`並べ替えに失敗（毎晩直る）: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    result.created.push({ tag, id, notes });
  }
  return result;
}

/** 記録に出す1行 */
export function describeResult(result: SetCollectionsResult) {
  if (result.mode === "off") return "";
  const parts = [
    result.mode === "dry_run" && result.planned.length ? `作る予定（お試し）: ${result.planned.join("、")}` : "",
    ...result.created.map((c) => `作った: ${c.tag}（${c.notes.join("・")}）`),
    ...result.skipped,
  ].filter(Boolean);
  return parts.join(" / ");
}
