// ワンピースカードの公式サイトの商品一覧（https://www.onepiece-cardgame.com/products/）から、
// 未開封品（ブースター・デッキなど）の名前・発売日・希望小売価格・写真を探す。
//
// 一覧の 1 件: <li class="linkListColBox"><a href="商品ページ">… data-src="パックの写真" … <h4 class="linkListColTitle">名前【OP-07】</h4>
//              … datetime="2024-02-24" … <span class="data">220円(税込)</span>
// 新しい弾の商品ページには「…のBOX画像」の写真もある（古い弾にはない）。

import { setNameFromOfficialTitle } from "./onepiece-sets";
export const OFFICIAL_ORIGIN = "https://www.onepiece-cardgame.com";
const LIST_URL = `${OFFICIAL_ORIGIN}/products/`;
const MAX_PAGES = 40;
const CACHE_MS = 6 * 60 * 60 * 1000;
const HEADERS = { "User-Agent": "Mozilla/5.0 (compatible; CardFlow)" };

export type OfficialCategory = "boosters" | "decks" | "others";

export type OfficialProduct = {
  category: OfficialCategory | null; // 公式サイトの分け方（ブースター・デッキ・その他）
  code: string; // 【】の中（例: OP-07）
  title: string; // 一覧の名前（例: ブースターパック 500年後の未来【OP-07】）
  name: string; // 【】と種類の言葉を外した名前（例: 500年後の未来）
  url: string;
  thumbnail: string | null; // パックの写真（一覧のもの）
  releaseDate: string | null; // 2024-02-24
  msrp: string | null; // 220円(税込)
};

/** 比べるための弾のコード（OP-07 / op07 / OP07 → OP07） */
export const codeKey = (value: string) => value.normalize("NFKC").toUpperCase().replace(/[^A-Z0-9]/g, "");

const decode = (text: string) =>
  text.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").trim();
// 写真の URL の後ろの「?_=…」（キャッシュよけ）は外す。同じ写真を二重に数えないため
const absolute = (url: string, base = LIST_URL) => {
  const resolved = new URL(decode(url), base);
  resolved.searchParams.delete("_");
  return resolved.toString();
};

const KIND_WORDS = /^(?:ブースターパック|エクストラブースター|プレミアムブースター|スタートデッキEX|スタートデッキ|アルティメットデッキ|ファミリーデッキセット)\s*/;

/** 一覧のページから商品を読む。あわせて全部で何ページあるか */
export function parseProductList(html: string): { products: OfficialProduct[]; lastPage: number } {
  const products: OfficialProduct[] = [];
  for (const block of html.split(/<li class="linkListColBox"/).slice(1)) {
    const category = block.match(/^\s*data-cat="([a-z]+)"/)?.[1];
    const href = block.match(/<a href="([^"]+)"/)?.[1];
    const title = block.match(/<h4 class="linkListColTitle">([\s\S]*?)<\/h4>/)?.[1];
    if (!href || !title) continue;
    const cleanTitle = decode(title.replace(/<[^>]+>/g, ""));
    const code = cleanTitle.match(/【([^】]+)】\s*$/)?.[1]?.trim() ?? "";
    const image = block.match(/data-src="([^"]+)"/)?.[1] ?? block.match(/<img[^>]+src="([^"]+)"/)?.[1];
    products.push({
      category: category === "boosters" || category === "decks" || category === "others" ? category : null,
      code,
      title: cleanTitle,
      name: cleanTitle.replace(/【[^】]*】\s*$/, "").replace(KIND_WORDS, "").trim(),
      url: absolute(href),
      thumbnail: image && !image.includes("img_thumbnail_sq") ? absolute(image) : null,
      releaseDate: block.match(/datetime="(\d{4}-\d{2}-\d{2})"/)?.[1] ?? null,
      msrp: decode(block.match(/class="linkListColPrice">[\s\S]*?<span class="data">([^<]+)<\/span>/)?.[1] ?? "") || null,
    });
  }
  const pages = [...html.matchAll(/[?&](?:amp;)?page=(\d+)/g)].map((match) => Number(match[1]));
  return { products, lastPage: Math.min(Math.max(1, ...pages), MAX_PAGES) };
}

/** 商品ページの写真。BOX の写真を先に（新しい弾だけ）、次にパックの写真 */
export function parseProductImages(html: string, pageUrl: string): string[] {
  const found: { url: string; rank: number }[] = [];
  for (const tag of html.match(/<img[^>]+>/g) ?? []) {
    const alt = tag.match(/alt="([^"]*)"/)?.[1] ?? "";
    const src = tag.match(/data-src="([^"]+)"/)?.[1] ?? tag.match(/\ssrc="([^"]+)"/)?.[1];
    if (!src) continue;
    const rank = /BOX画像/.test(alt) ? 0 : /パック画像|デッキ画像|商品画像/.test(alt) && /img_item/.test(src) ? 1 : -1;
    if (rank >= 0) found.push({ url: absolute(src, pageUrl), rank });
  }
  const urls = found.sort((a, b) => a.rank - b.rank).map((item) => item.url);
  return [...new Set(urls)];
}

let cache: { at: number; products: OfficialProduct[] } | null = null;

export async function fetchText(url: string) {
  const response = await fetch(url, { headers: HEADERS, cache: "no-store", signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`公式サイトを開けませんでした（${response.status}）`);
  return response.text();
}

/** 同じ商品（ページと名前が同じ）を1つにする。同じページに別の名前の商品が並ぶこともある（バインダー Ver.1〜3 など） */
export function uniqueProducts(products: OfficialProduct[]) {
  const seen = new Set<string>();
  return products.filter((product) => {
    const key = `${product.url} ${product.title}`;
    return !seen.has(key) && Boolean(seen.add(key));
  });
}

/** 公式サイトの商品一覧を全部読む（6時間覚えておく） */
export async function officialProducts(): Promise<OfficialProduct[]> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.products;
  const readAll = async () => {
    const first = parseProductList(await fetchText(`${LIST_URL}?subcategory=all&page=1`));
    const rest = await Promise.all(
      Array.from({ length: first.lastPage - 1 }, (_, index) => fetchText(`${LIST_URL}?subcategory=all&page=${index + 2}`).then((html) => parseProductList(html).products)),
    );
    return [...first.products, ...rest.flat()];
  };
  // 発売日が同じ商品の並びは読むたびに変わり、ページの境目で同じ商品が2回出て、ほかの商品が抜けることがある（2026-12-30）。
  // 重なりがあれば読み直して、抜けた商品を足す（全部で3回まで）
  let read = await readAll();
  let products = uniqueProducts(read);
  for (let round = 0; round < 2 && products.length < read.length; round++) {
    const total = read.length;
    read = await readAll();
    products = uniqueProducts([...products, ...read]);
    if (products.length >= total) break;
  }
  cache = { at: Date.now(), products };
  return products;
}

/** 商品ページを開いて写真を足す（BOX・パックの順。開けなくても一覧の写真は使う） */
export async function withImages(product: OfficialProduct): Promise<OfficialProduct & { images: string[] }> {
  let images: string[] = [];
  try {
    images = parseProductImages(await fetchText(product.url), product.url);
  } catch {
    // 商品ページが開けなくても、一覧の写真は使える
  }
  if (product.thumbnail && !images.includes(product.thumbnail)) images.push(product.thumbnail);
  return { ...product, images };
}

/** 弾のコードに合う商品（例: OP-07） */
export async function findOfficialProduct(setCode: string) {
  const key = codeKey(setCode);
  if (!key) return null;
  const product = (await officialProducts()).find((item) => item.code && codeKey(item.code) === key);
  return product ? withImages(product) : null;
}

/** 弾のコード（OP-19 など）→ 公式サイトの商品名から取った日本語の名前。読めなければ空（サブカテゴリは弾のコードだけになる） */
export async function officialSetNames(codes: string[]): Promise<Record<string, string>> {
  const wanted = new Set(codes.map(codeKey).filter(Boolean));
  if (!wanted.size) return {};
  try {
    const out: Record<string, string> = {};
    for (const product of await officialProducts()) {
      if (!product.code || !wanted.has(codeKey(product.code))) continue;
      const name = setNameFromOfficialTitle(product.title);
      if (name) out[codeKey(product.code)] ??= name;
    }
    return out;
  } catch (error) {
    console.error("公式サイトから弾の名前を読めませんでした", error);
    return {};
  }
}

/** 公式サイトの商品ページの URL か（貼り付けた URL。https://www.onepiece-cardgame.com/products/… だけ） */
export function officialPageUrl(value: string) {
  try {
    const url = new URL(value.trim());
    if (url.hostname !== "www.onepiece-cardgame.com" || !/^\/products\/.+\.(?:html|php)$/.test(url.pathname)) return null;
    return `${OFFICIAL_ORIGIN}${url.pathname}`;
  } catch {
    return null;
  }
}

/** 商品ページの名前（一覧にないときに使う。<title> の「 | 」「 − 」より前） */
export function parsePageTitle(html: string) {
  const title = decode(html.match(/<title>([^<]*)<\/title>/)?.[1] ?? "").split(/\s[|｜−–-]\s/)[0]?.trim() ?? "";
  return title;
}

/** 公式サイトの、商品ページ以外のページ（イベント・ニュースなど）の URL。#section-3 は、そのページの 3 番目の見出しの商品 */
export function officialOtherPageUrl(value: string): { url: string; section: number | null } | null {
  try {
    const url = new URL(value.trim());
    if (url.hostname !== "www.onepiece-cardgame.com" || officialPageUrl(value)) return null;
    if (!/^\/(?:[\w.-]+\/)*[\w.-]+\.(?:html|php)$/.test(url.pathname)) return null;
    const section = url.hash.match(/^#section-(\d+)$/)?.[1];
    return { url: `${OFFICIAL_ORIGIN}${url.pathname}`, section: section === undefined ? null : Number(section) };
  } catch {
    return null;
  }
}

export type PageSection = { index: number; title: string; images: string[] };

// 商品の写真でないもの（アプリのボタン・アイコン・ロゴ・共通の飾り）
const NOT_PRODUCT_IMAGE = /\/system\/|\/renewal\/images\/common\/|\bico[_-]|logo/i;

/** 商品ページ以外のページを、見出し（h2〜h4）ごとに分け、見出しの下に写真がある所だけ返す（例: イベントのページの「ファンフェスタセット2026」） */
export function parsePageSections(html: string, pageUrl: string): PageSection[] {
  // 本文だけを見る（上のメニュー・下のバナーの写真を拾わない）
  const start = html.search(/class="pageTit"/);
  const end = html.search(/class="footerBnr|<footer/);
  const body = html.slice(start >= 0 ? start : 0, end > start ? end : html.length);
  const sections: PageSection[] = [];
  let current: PageSection | null = null;
  for (const match of body.matchAll(/<(h[2-4])\b[^>]*>([\s\S]*?)<\/\1>|<img[^>]+>/g)) {
    if (match[1]) {
      const title = decode(match[2].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ");
      current = { index: sections.length, title, images: [] };
      sections.push(current);
      continue;
    }
    const src = match[0].match(/data-src="([^"]+)"/)?.[1] ?? match[0].match(/\ssrc="([^"]+)"/)?.[1];
    if (!current || !src || NOT_PRODUCT_IMAGE.test(src)) continue;
    const image = absolute(src, pageUrl);
    // 公式サイトの写真だけ（よそのサイトの写真は取り込まない）
    if (!image.startsWith(`${OFFICIAL_ORIGIN}/`)) continue;
    if (!current.images.includes(image)) current.images.push(image);
  }
  return sections.filter((section) => section.title && section.images.length);
}

/** 商品ページ以外のページの、見出しごとの商品（候補） */
export async function officialPageSections(url: string) {
  return parsePageSections(await fetchText(url), url);
}

/** 見出しの名前から、商品として使う値（【】のコード・種類の言葉を外した名前） */
export function sectionProduct(section: PageSection, pageUrl: string): OfficialProduct & { images: string[] } {
  const title = section.title.replace(/^[—―ー-]\s*/, "");
  return {
    category: null, code: title.match(/【([^】]+)】\s*$/)?.[1]?.trim() ?? "", title,
    name: title.replace(/【[^】]*】\s*$/, "").replace(KIND_WORDS, "").trim(), url: `${pageUrl}#section-${section.index}`,
    thumbnail: section.images[0] ?? null, releaseDate: null, msrp: null, images: section.images,
  };
}

/** 商品ページの URL で探す。一覧にあれば一覧の内容、なければページの名前と写真だけ */
export async function officialProductByUrl(value: string) {
  const url = officialPageUrl(value);
  if (!url) return null;
  const listed = (await officialProducts()).find((item) => item.url === url);
  if (listed) return withImages(listed);
  const html = await fetchText(url);
  const title = parsePageTitle(html);
  if (!title) return null;
  return {
    category: null, code: title.match(/【([^】]+)】\s*$/)?.[1]?.trim() ?? "", title,
    name: title.replace(/【[^】]*】\s*$/, "").replace(KIND_WORDS, "").trim(), url, thumbnail: null,
    releaseDate: null, msrp: null, images: parseProductImages(html, url),
  };
}

const searchKey = (value: string) => value.normalize("NFKC").toLowerCase().replace(/[\s\-‐－ー―_・&＆!！?？()（）［］\[\]【】「」『』.,、。'"]/g, "");

/** 言葉で探す（全部の言葉を含む商品。スリーブ・プレイマットなど弾のコードがない商品用） */
export function searchProducts(products: OfficialProduct[], words: string, categories: OfficialCategory[] = [], limit = 20) {
  const keys = words.normalize("NFKC").split(/\s+/).map(searchKey).filter(Boolean);
  if (!keys.length) return [];
  return products
    .filter((product) => !categories.length || (product.category && categories.includes(product.category)))
    .filter((product) => keys.every((key) => searchKey(product.title).includes(key)))
    .slice(0, limit);
}

// ---- バナーの画面: 商品ページの上の大きな絵（mvCol）から、キービジュアル・弾のロゴ・パッケージを取る ----
// 新しい作りの商品ページ（2026 年〜。OP-18・EB-05・ST-30 など）:
//   <section class="mvCol"> … <h2 class="mvColLogo"><img ロゴ></h2> … <div class="mvColPkg"><img パック></div>
//   … <p class="text text-date">2026年11月21日[土]発売</p> … <div class="mvColImg"><img キービジュアル></div></section>
// 発売前の弾のページ（OP-19 など）は mvCol がなく、写真（ピロー・BOX）と発売日だけ。古い弾（.php）は文字入りの絵 1 枚だけなので取らない。

export type OfficialBannerImages = { title: string; releaseDate: string | null; art: string | null; logo: string | null; pack: string | null };

const NO_IMAGE = /img_noimage|img_thumbnail_sq/;

const imageSrc = (tag: string | undefined) => tag?.match(/data-src="([^"]+)"/)?.[1] ?? tag?.match(/\ssrc="([^"]+)"/)?.[1];

/** 公式サイトの写真の URL（よそのサイト・空の写真は null） */
function officialImage(src: string | undefined, pageUrl: string) {
  if (!src || NO_IMAGE.test(src)) return null;
  const url = absolute(src, pageUrl);
  return url.startsWith(`${OFFICIAL_ORIGIN}/`) ? url : null;
}

/** 商品ページの発売日（2027-02-27）。上の大きな絵の「2026年11月21日[土]発売」、なければ商品の情報の「発売日」
 *  （新しい作り: <dt>発売日</dt><dd>2027年2月27日(土)</dd>、古い弾: <h4 class="prodStatusTit">発売日</h4><div …>2024.02.24(土)</div>）。日まで決まっていなければ null */
export function parseReleaseDate(html: string): string | null {
  const date =
    html.match(/class="text text-date">\s*(\d{4})年(\d{1,2})月(\d{1,2})日/) ??
    html.match(/発売日\s*<\/(?:dt|h4)>\s*<(?:dd|div)\b[^>]*>\s*(\d{4})[年.](\d{1,2})[月.](\d{1,2})/);
  return date ? `${date[1]}-${date[2].padStart(2, "0")}-${date[3].padStart(2, "0")}` : null;
}

/** 目印（class）の後ろの最初の写真 */
function imageAfter(block: string, marker: RegExp, pageUrl: string) {
  const at = block.search(marker);
  return at < 0 ? null : officialImage(imageSrc(block.slice(at).match(/<img[^>]+>/)?.[0]), pageUrl);
}

/** 商品ページから、バナーに使う 3 つの写真（キービジュアル・ロゴ・パッケージ）と発売日 */
export function parseBannerImages(html: string, pageUrl: string): OfficialBannerImages {
  const start = html.search(/<section class="mvCol[\s"]/);
  const end = start < 0 ? -1 : html.indexOf("</section>", start);
  const hero = start < 0 ? "" : html.slice(start, end < 0 ? undefined : end);
  const logoAt = hero.search(/class="mvColLogo[\s"]/);
  const logoAlt = logoAt < 0 ? "" : decode(hero.slice(logoAt).match(/<img[^>]+>/)?.[0].match(/alt="([^"]*)"/)?.[1] ?? "");
  // 上の大きな絵がないページは、写真の中のパック（ピロー）・デッキ・商品の写真、なければ BOX の写真
  let pack = imageAfter(hero, /class="mvColPkg[\s"]/, pageUrl);
  if (!pack) {
    const photos = (html.match(/<img[^>]+>/g) ?? []).map((tag) => ({ alt: tag.match(/alt="([^"]*)"/)?.[1] ?? "", url: officialImage(imageSrc(tag), pageUrl) }));
    pack =
      photos.find((photo) => photo.url && /img_item/.test(photo.url) && /ピロー画像|パック画像|デッキ画像|商品画像/.test(photo.alt))?.url ??
      photos.find((photo) => photo.url && /BOX画像/.test(photo.alt))?.url ??
      null;
  }
  return {
    title: logoAlt || parsePageTitle(html),
    releaseDate: parseReleaseDate(html),
    art: imageAfter(hero, /class="mvColImg[\s"]/, pageUrl),
    logo: imageAfter(hero, /class="mvColLogo[\s"]/, pageUrl),
    pack,
  };
}

/** バナーの画面で中継してよい写真か（公式サイトの写真の置き場所だけ） */
export function officialImageUrl(value: string) {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.hostname !== "www.onepiece-cardgame.com" || url.port) return null;
    if (!/^\/(?:onepiececg|renewal\/images|images)\/[\w./-]+\.(?:webp|png|jpe?g)$/i.test(url.pathname)) return null;
    return `${OFFICIAL_ORIGIN}${url.pathname}`;
  } catch {
    return null;
  }
}

/** 商品ページの URL か弾のコード（OP-18 など）から、バナーに使う写真を探す。見つからなければ null */
export async function officialBannerImages(input: { url?: string; code?: string }) {
  let url = input.url ? officialPageUrl(input.url) : null;
  let listed: OfficialProduct | undefined;
  if (!url && input.code) {
    const key = codeKey(input.code);
    listed = key ? (await officialProducts()).find((item) => item.code && codeKey(item.code) === key) : undefined;
    url = listed?.url ?? null;
  }
  if (!url) return null;
  const found = parseBannerImages(await fetchText(url), url);
  return { ...found, url, title: found.title || listed?.title || "", releaseDate: found.releaseDate ?? listed?.releaseDate ?? null };
}
