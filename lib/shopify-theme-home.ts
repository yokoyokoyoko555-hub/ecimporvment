import { shopifyGraphql } from "./shopify-api";
import { mainThemeId, readThemeJson, writeThemeJson, type HeaderGroup } from "./shopify-theme-banner";

// バナーの画面から、Shopify のトップページの「商品の段」（テーマの templates/index.json の binks-products）を直す（2026-12-27）。
// 段ごとに出す一覧（コレクション）を入れ替える・段の並びを変える・段を出す／隠す・商品の段を足す／消す（足す・消すは 2026-12-28）。
// binx-global の store/theme.py は、店のトップページをそのまま残すので、ここで直したものを消さない。

export const HOME_TEMPLATE = "templates/index.json";
export const PRODUCTS_TYPE = "binks-products";

export type HomeRow = { key: string; type: string; collection: string; title: string; limit: number; disabled: boolean };
export type HomeRowChange = { key: string; collection?: string; disabled?: boolean };

// 画面で足した段の仮の key（保存するときに本当の key を付ける）
export const NEW_ROW_PREFIX = "new:";
// Shopify のテンプレートに置ける段の数の上限
export const MAX_HOME_SECTIONS = 25;
const newSectionKey = (index: number) => `cardflow_products_${Date.now()}_${index}`;
export type Collection = { handle: string; title: string; count: number };

const HANDLE = /^[a-z0-9][a-z0-9-]{0,254}$/;

/** トップページの段を、上から順に返す */
export function readHomeRows(group: HeaderGroup): HomeRow[] {
  return group.order.flatMap((key) => {
    const section = group.sections[key] as (HeaderGroup["sections"][string] & { disabled?: boolean }) | undefined;
    if (!section) return [];
    const settings = section.settings ?? {};
    return [{
      key, type: section.type, collection: String(settings.collection ?? ""), title: String(settings.title ?? ""),
      limit: Number(settings.limit ?? 0) || 0, disabled: section.disabled === true,
    }];
  });
}

/**
 * 段を直した形を返す。rows は残す段と足す段（key が NEW_ROW_PREFIX で始まる）を、新しい並びで全部並べたもの。
 * removed は消す段の key（消せるのは商品の段だけ）。今の段は rows か removed のどちらかに1回ずつ入っていないと止める（ほかで変えられたとみる）。
 * collection を変えられるのは商品の段（binks-products）だけ。変えたら見出しは空にする（空ならコレクションの名前が出る）
 */
export function applyHomeRows(group: HeaderGroup, rows: HomeRowChange[], known?: Set<string>, removed: string[] = [], keyFor = newSectionKey): HeaderGroup {
  const kept = rows.filter((row) => !row.key.startsWith(NEW_ROW_PREFIX)).map((row) => row.key);
  const listed = [...kept, ...removed];
  if (listed.length !== group.order.length || new Set(listed).size !== listed.length || !listed.every((key) => key in group.sections && group.order.includes(key)))
    throw new Error("トップページの段が変わっています（ほかの人が変えたかもしれません）。読み直してから直してください");
  if (removed.some((key) => group.sections[key].type !== PRODUCTS_TYPE)) throw new Error("消せるのは商品の段だけです");
  if (rows.length > MAX_HOME_SECTIONS) throw new Error(`トップページの段は ${MAX_HOME_SECTIONS} 段までです`);
  const checkHandle = (value: string) => {
    const handle = value.trim().toLowerCase();
    if (!HANDLE.test(handle)) throw new Error(value ? `一覧のハンドル「${value}」が正しくありません` : "足した段の一覧を選んでください");
    if (known && !known.has(handle)) throw new Error(`一覧「${handle}」が店にありません。読み直してから選んでください`);
    return handle;
  };
  const sections = { ...group.sections };
  for (const key of removed) delete sections[key];
  const order = rows.map((row, index) => {
    if (row.key.startsWith(NEW_ROW_PREFIX)) {
      // テーマ（binx-global の theme.py）が作る商品の段と同じ形
      let key = keyFor(index);
      while (key in sections) key = `${key}_`;
      const section: HeaderGroup["sections"][string] & { disabled?: boolean } = {
        type: PRODUCTS_TYPE, settings: { title: "", collection: checkHandle(row.collection ?? ""), limit: 12, show_empty: false },
      };
      if (row.disabled) section.disabled = true;
      sections[key] = section;
      return key;
    }
    const section = { ...sections[row.key] } as HeaderGroup["sections"][string] & { disabled?: boolean };
    if (row.collection !== undefined) {
      const now = String(section.settings?.collection ?? "");
      if (row.collection.trim().toLowerCase() !== now) {
        if (section.type !== PRODUCTS_TYPE) throw new Error("一覧を入れ替えられるのは商品の段だけです");
        section.settings = { ...(section.settings ?? {}), collection: checkHandle(row.collection), title: "" };
      }
    }
    if (row.disabled !== undefined) {
      if (row.disabled) section.disabled = true;
      else delete section.disabled;
    }
    sections[row.key] = section;
    return row.key;
  });
  return { ...group, sections, order };
}

// ---- 店とのやりとり ----

export async function readHome() {
  const themeId = await mainThemeId();
  const group = await readThemeJson(themeId, HOME_TEMPLATE, "トップページ");
  return { themeId, group, rows: readHomeRows(group) };
}

export const writeHome = (themeId: string, group: HeaderGroup) => writeThemeJson(themeId, HOME_TEMPLATE, group);

/** 店の一覧（コレクション）。名前の順 */
export async function listCollections(): Promise<Collection[]> {
  const out: Collection[] = [];
  let after: string | null = null;
  for (let page = 0; page < 8; page++) {
    const data: { collections: { nodes: { handle: string; title: string; productsCount: { count: number } | null }[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } } =
      await shopifyGraphql(
        "query($a:String){collections(first:250,after:$a,sortKey:TITLE){nodes{handle title productsCount{count}} pageInfo{hasNextPage endCursor}}}",
        { a: after },
      );
    out.push(...data.collections.nodes.map((node) => ({ handle: node.handle, title: node.title, count: node.productsCount?.count ?? 0 })));
    if (!data.collections.pageInfo.hasNextPage) break;
    after = data.collections.pageInfo.endCursor;
  }
  return out;
}
