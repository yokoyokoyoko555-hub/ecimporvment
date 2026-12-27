import { shopifyGraphql } from "./shopify-api";
import { mainThemeId, readThemeJson, writeThemeJson, type HeaderGroup } from "./shopify-theme-banner";

// バナーの画面から、Shopify のトップページの「商品の段」（テーマの templates/index.json の binks-products）を直す（2026-12-27）。
// 段ごとに出す一覧（コレクション）を入れ替える・段の並びを変える・段を出す／隠す。段を足す・消すは店の「カスタマイズ」画面で。
// binx-global の store/theme.py は、店のトップページを読んでから書くので、ここで直したものを消さない（新しく足した段だけ後ろに足す）。

export const HOME_TEMPLATE = "templates/index.json";
export const PRODUCTS_TYPE = "binks-products";

export type HomeRow = { key: string; type: string; collection: string; title: string; limit: number; disabled: boolean };
export type HomeRowChange = { key: string; collection?: string; disabled?: boolean };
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
 * 段を直した形を返す。rows は今の段を全部、新しい並びで並べたもの（足す・消すはしない）。
 * collection を変えられるのは商品の段（binks-products）だけ。変えたら見出しは空にする（空ならコレクションの名前が出る）
 */
export function applyHomeRows(group: HeaderGroup, rows: HomeRowChange[], known?: Set<string>): HeaderGroup {
  const keys = rows.map((row) => row.key);
  if (keys.length !== group.order.length || new Set(keys).size !== keys.length || !keys.every((key) => key in group.sections && group.order.includes(key)))
    throw new Error("トップページの段が変わっています（ほかの人が変えたかもしれません）。読み直してから直してください");
  const sections = { ...group.sections };
  for (const row of rows) {
    const section = { ...sections[row.key] } as HeaderGroup["sections"][string] & { disabled?: boolean };
    if (row.collection !== undefined) {
      const handle = row.collection.trim().toLowerCase();
      const now = String(section.settings?.collection ?? "");
      if (handle !== now) {
        if (section.type !== PRODUCTS_TYPE) throw new Error("一覧を入れ替えられるのは商品の段だけです");
        if (!HANDLE.test(handle)) throw new Error(`一覧のハンドル「${row.collection}」が正しくありません`);
        if (known && !known.has(handle)) throw new Error(`一覧「${handle}」が店にありません。読み直してから選んでください`);
        section.settings = { ...(section.settings ?? {}), collection: handle, title: "" };
      }
    }
    if (row.disabled !== undefined) {
      if (row.disabled) section.disabled = true;
      else delete section.disabled;
    }
    sections[row.key] = section;
  }
  return { ...group, sections, order: keys };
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
