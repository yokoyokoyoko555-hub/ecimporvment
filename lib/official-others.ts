// ワンピースカード公式サイトの「その他」（スリーブ・プレイマット・カードコレクション）を、まとめて CardFlow に入れる（2026-12-30 ユーザーの依頼）。
// 店のスリーブ（SV10-）・プレイマット（PM-）・ファイル（FILE）はほとんど前から売っているので、まず店の商品を探してつなぎ、ないものだけ新しい商品にする。
// ストレージボックス・カードケース・バインダー・ダイス・周年セットなどは一覧に出さない（2026-12-30 ユーザー決定）
import { ONEPIECE_NAMES } from "./onepiece-names";
import type { OfficialProduct } from "./onepiece-products";
import { hasJapanese } from "./shopify-csv";
import type { SupplyType } from "./official-others-types";
import type { ExistingBoxMatch, ExistingBoxRow } from "./special-products";

export * from "./official-others-types";

/** 店の商品コード。スリーブは 10 枚売りだけ（50 枚売り SV50- は使わない） */
const SUPPLY_CODES: Record<SupplyType, RegExp> = { sleeve: /^SV10-/i, playmat: /^PM-\d+$/i, file: /^FILE\d+$/i };

/** 公式の「その他」の商品の種類。取り込まない商品は null */
export function supplyType(product: Pick<OfficialProduct, "category" | "title">): SupplyType | null {
  if (product.category !== "others" || /カードケース|ストレージ|バインダー/.test(product.title)) return null;
  if (/プレイマット/.test(product.title)) return "playmat";
  if (/カードコレクション/.test(product.title)) return "file";
  return /スリーブ/.test(product.title) ? "sleeve" : null;
}

export const isSupplyCode = (type: SupplyType, code: string) => SUPPLY_CODES[type].test(code.trim());

/** 次の FILE の番号。店の商品（admin）と CardFlow の商品から数える */
export function nextFileCode(codes: string[]) {
  const last = Math.max(0, ...codes.map((code) => Number(code.trim().match(/^FILE(\d+)$/i)?.[1] ?? 0)));
  return `FILE${String(last + 1).padStart(2, "0")}`;
}

/** プレイマットの英語の名前。店の名前の（麦わらの一味）は、公式の名前になければ後ろに付ける */
export function englishPlaymatName(title: string, shopName: string) {
  const english = englishSupplyName("playmat", title);
  const art = supplyBaseName(shopName).match(/[（(]([^）)]+)[）)]/)?.[1] ?? "";
  if (!english || !art || supplyKey(title).includes(supplyKey(art))) return english;
  const artEnglish = englishSupplyName("playmat", art);
  return artEnglish && !english.includes(artEnglish) ? `${english} (${artEnglish})` : english;
}


/** 比べるための形。全角・空白・記号・大文字小文字の違いをなくす */
export const supplyKey = (value: string) =>
  value.replace(/[\u200b\ufeff]/g, "").normalize("NFKC").toLowerCase()
    .replace(/one\s*pieceカードゲーム|one\s*piece\s+カードゲーム/g, "")
    .replace(/3(?=兄弟)/g, "三").replace(/[\s\-‐－ー―・･&＆'’`"、。,.()（）]/g, "").replace(/islandark/g, "islandarc");

/** 店のスリーブの名前から、枚数・種類・番号の印を外す（【10枚】オフィシャルカードスリーブ9 シュガー【スリーブ】【35】） */
export const supplyBaseName = (name: string) => name.replace(/【[^】]*】/g, " ").replace(/\s+/g, " ").trim();

/** 数字の途中で切れないように、前から同じか（スリーブ1 と スリーブ10 を分ける） */
const startsWithKey = (value: string, prefix: string) => value.startsWith(prefix) && !(/\d$/.test(prefix) && /^\d/.test(value.slice(prefix.length)));
const sleeveKey = (name: string) => supplyKey(supplyBaseName(name)).replace(/^カドスリブ(?=baseshop)/, "");

/**
 * 店のスリーブを、公式の商品ごとに分ける。店の名前の始まりが公式の商品名と同じものを、いちばん長く合う商品に入れる
 * （「リミテッドエディションvol.2 …」を「リミテッドエディション」に入れないように、公式の一覧の全部と比べる）
 */
export function sleevesOf(title: string, titles: string[], rows: ExistingBoxRow[]) {
  const wanted = supplyKey(title);
  const keys = [...new Set(titles.map(supplyKey))].sort((left, right) => right.length - left.length);
  return rows.filter((row) => row.product_code && isSupplyCode("sleeve", row.product_code) && !row.is_damaged)
    .filter((row) => keys.find((key) => startsWithKey(sleeveKey(row.product_name), key)) === wanted);
}

const text = (html: string) =>
  html.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&#0?39;/g, "'").replace(/&quot;/g, '"').replace(/[\u200b\ufeff]/g, "").replace(/[\s　]+/g, " ").trim();

export type Design = { name: string; image: string | null };

/** 公式の商品ページから、絵柄の名前（「オフィシャルカードスリーブ 9 シュガー」）と写真。名前が書かれていないページは空。count は「全4種」の数 */
export function parseDesigns(html: string, title: string, pageUrl: string): { designs: Design[]; count: number | null } {
  const key = supplyKey(title);
  const images = [...html.matchAll(/<img[^>]+>/g)].flatMap(([tag]) => {
    const alt = text(tag.match(/alt="([^"]*)"/)?.[1] ?? "").match(/^『(.+)』の商品画像$/)?.[1]?.trim();
    const src = tag.match(/data-src="([^"]+)"/)?.[1] ?? tag.match(/\ssrc="([^"]+)"/)?.[1];
    return alt && src && startsWithKey(supplyKey(alt), key) && supplyKey(alt) !== key ? [{ name: alt, image: new URL(src, pageUrl).toString() }] : [];
  });
  const block = html.match(/商品名\s*<\/(?:dt|h4)>\s*<(dd|div)[^>]*>([\s\S]*?)<\/\1>/)?.[2] ?? "";
  const listed = [...block.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map((match) => text(match[1]).replace(/^・/, "").trim()).filter(Boolean);
  const names = [...new Set(listed.length ? listed : images.map((image) => image.name))];
  const count = Number(html.match(/内容\s*<\/(?:dt|h4)>[\s\S]{0,300}?全(\d+)種/)?.[1] ?? 0) || null;
  return {
    designs: names.map((name) => ({ name, image: images.find((image) => supplyKey(image.name) === supplyKey(name))?.image ?? null })),
    count,
  };
}

export type SupplyRow = { name: string; existing: ExistingBoxRow | null; candidates: ExistingBoxRow[]; image: string | null; note: string };

/** 絵柄の名前だけの部分（公式の商品名の後ろ） */
const designPart = (name: string, title: string) => sleeveKey(name).slice(supplyKey(title).length).replace(/^vol1/, "");

/** スリーブの 1 商品を、絵柄ごとの行にする。店にある絵柄は店の商品、ないものだけ新しい商品 */
export function sleeveRows(title: string, titles: string[], found: ReturnType<typeof parseDesigns>, rows: ExistingBoxRow[]): SupplyRow[] {
  const shop = sleevesOf(title, titles, rows);
  const left = new Set(found.designs);
  const out: SupplyRow[] = shop.map((row) => {
    const part = designPart(row.product_name, title);
    const same = [...left].map((design) => ({ design, part: designPart(design.name, title) }))
      .filter((item) => item.part === part || (item.part && part && (part.startsWith(item.part) || item.part.startsWith(part))))
      .sort((a, b) => Number(b.part === part) - Number(a.part === part) || b.part.length - a.part.length)[0]?.design;
    if (same) left.delete(same);
    return { name: supplyBaseName(row.product_name), existing: row, candidates: [], image: same?.image ?? null, note: "" };
  });
  // 店に公式と同じ数だけあれば、名前の書き方が違うだけなので、新しい商品は作らない
  const total = found.designs.length || found.count;
  if (shop.length && (!total || shop.length >= total)) {
    if (!total) out[0].note = "公式のページに絵柄の名前がないので、店にある絵柄だけを出しています";
    return out;
  }
  if (found.designs.length) {
    const unmatched = shop.filter((row) => !found.designs.some((design) => !left.has(design) && designPart(row.product_name, title).startsWith(designPart(design.name, title))));
    return [...out, ...[...left].map((design) => ({ name: design.name, existing: null, candidates: unmatched, image: design.image, note: "" }))];
  }
  if (shop.length) out[0].note = `公式は全${total}種です。店にあるのは${shop.length}種です`;
  else out.push({
    name: title, existing: null, candidates: [], image: null,
    note: total && total > 1 ? `全${total}種ですが、公式のページに絵柄の名前がありません。絵柄ごとに分けるときは1件ずつ登録してください` : "",
  });
  return out;
}

/** プレイマット・カードコレクションの店の商品。名前の決め手（リミテッドエディションvol.6・ナミ&ロビン など）が入っている 1 件だけつなぐ。決まらなければ全部を候補にする */
export function singleRow(type: "playmat" | "file", title: string, rows: ExistingBoxRow[]): SupplyRow {
  const strip = (value: string) => supplyKey(value).replace(/オフィシャルプレイマット|リミテッドプレイマット|プレイマット|カドセット|baseshop|プレミアムカドコレクション|リミテッドカドコレクション|カドコレクション|【|】|未開封|未使用|プレコレ/g, "");
  const shop = rows.filter((row) => row.product_code && isSupplyCode(type, row.product_code) && !row.is_damaged);
  const isBase = (value: string) => /baseshop/.test(supplyKey(value));
  const wanted = strip(title);
  const sameShop = shop.filter((row) => isBase(row.product_name) === isBase(title));
  const exact = sameShop.filter((row) => wanted && strip(row.product_name) === wanted);
  // 「五老星」「vol2」のように分け、全部が入っているもの（vol1 と vol10 は分ける）
  const parts = wanted.split(/(vol\d+)/).filter(Boolean);
  const holds = sameShop.filter((row) => {
    const name = strip(row.product_name);
    return parts.some((part) => !/^vol/.test(part)) && parts.every((part) => {
      const at = name.indexOf(part);
      return at >= 0 && !(/\d$/.test(part) && /^\d/.test(name.slice(at + part.length)));
    });
  });
  const match = exact.length === 1 ? exact[0] : type === "playmat" && !exact.length && holds.length === 1 ? holds[0] : null;
  return { name: title, existing: match, candidates: match ? [] : shop, image: null, note: "" };
}

/** 1 つの絵柄だけの商品（プレイマット・カードコレクション）の写真。商品ページの写真、古いページは上の大きな写真 */
export function mainImages(html: string, pageUrl: string, images: string[], thumbnail: string | null) {
  if (images.some((url) => url !== thumbnail)) return images.filter((url) => url !== thumbnail).slice(0, 8);
  const src = html.match(/<img[^>]+(?:data-)?src="([^"]*\/mv_01\.(?:jpe?g|png|webp)[^"]*)"/)?.[1];
  return src ? [new URL(src, pageUrl).toString()] : images;
}

export const toMatch = (row: ExistingBoxRow): ExistingBoxMatch => ({
  code: row.product_code!.trim(), name: row.product_name, price: row.sale_price,
  ...(row.store_stock === undefined ? {} : { store_stock: row.store_stock, office_stock: row.office_stock ?? 0, cost: row.cost ?? null, has_image: Boolean(row.has_image) }),
});

// ---- 英語の商品名（Shopify）。公式の英語のカード名と、下の言葉で置きかえる。日本語が残ったら空にして、画面で入れてもらう ----
const WORDS: [string, string][] = [
  ["オフィシャルプレイマット&カードセット", "Official Playmat & Card Set"], ["オフィシャルプレイマット", "Official Playmat"],
  ["リミテッドプレイマット", "Limited Playmat"], ["プレイマット", "Playmat"],
  ["オフィシャルカードスリーブ", "Official Card Sleeves"], ["リミテッドカードスリーブ", "Limited Card Sleeves"], ["カードスリーブ", "Card Sleeves"],
  ["プレミアムカードコレクション", "Premium Card Collection"], ["リミテッドカードコレクション", "Limited Card Collection"],
  ["ベストセレクション", "Best Selection"], ["リーダーコレクション", "Leader Collection"], ["ガールズエディション", "Girls Edition"],
  ["公認店エディション", "Authorized Store Edition"], ["リミテッドエディション", "Limited Edition"], ["プレミアムマット", "Premium Matte"],
  ["チャンピオンシップ", "Championship "], ["メラメラの実争奪戦", "Flame-Flame Fruit Battle"], ["熊本県スペシャル", "Kumamoto Special"], ["25周年エディション", "25th Anniversary Edition"],
  ["バロックワークス", "Baroque Works"], ["麦わらの一味", "Straw Hat Crew"], ["旧四皇", "Former Four Emperors"], ["四皇", "Four Emperors"], ["五老星", "Five Elders"],
  ["三大将", "Three Admirals"], ["三船長", "Three Captains"], ["三兄弟", "Three Brothers"], ["3兄弟", "Three Brothers"], ["海軍", "Navy"], ["悪魔の実", "Devil Fruits"],
  ["ゴムゴムの実", "Gum-Gum Fruit"], ["メロメロの実", "Love-Love Fruit"], ["グラグラの実", "Tremor-Tremor Fruit"], ["ゴロゴロの実", "Rumble-Rumble Fruit"],
  ["ウォーターセブン", "Water Seven"], ["空島", "Skypiea"], ["インペルダウン", "Impel Down"], ["ホールケーキアイランド", "Whole Cake Island"], ["ワノ国", "Wano"],
  ["エルバフ", "Elbaph"], ["エッグヘッド", "Egghead"], ["一番自由な未来", "The Freest Future"], ["幼少期", "Childhood"], ["ドット", "Pixel Art"], ["ニカ", "Nika"],
  ["ゴーイング・メリー号", "Going Merry"], ["バギーズデリバリー", "Buggy's Delivery"], ["大型船コレクション", "Grand Ship Collection"], ["帽子総柄", "Hat Pattern"], ["海賊旗", "Jolly Roger"],
  ["スタンダード", "Standard "], ["ミントグリーン", "Mint Green"], ["レモン", "Lemon"], ["オレンジ", "Orange "], ["パープル", "Purple "], ["ブルー", "Blue "], ["ブラック", "Black "],
  ["ホワイト", "White "], ["グリーン", "Green "], ["レッド", "Red "], ["ピンク", "Pink "], ["ゴールド", "Gold "], ["シルバー", "Silver "],
  // カードの名前にない呼び方（名前だけの短い形）
  ["ルフィ", "Luffy"], ["ゾロ", "Zoro"], ["ナミ", "Nami"], ["ロビン", "Robin"], ["ビビ", "Vivi"], ["エース", "Ace"], ["サボ", "Sabo"], ["ロー", "Law"], ["ボニー", "Bonney"],
  ["ミホーク", "Mihawk"], ["ペローナ", "Perona"], ["ベポ", "Bepo"], ["ラブーン", "Laboon"], ["ブルック", "Brook"], ["サンジ", "Sanji"], ["カルー", "Karoo"], ["アルベル", "Alber"], ["シャンクス", "Shanks"], ["ウタ", "Uta"],
];
const normalizeJa = (value: string) => value.replace(/[\u200b\ufeff]/g, "").normalize("NFKC").replace(/･/g, "・");
let dictionary: [string, string][] | null = null;
function words() {
  if (dictionary) return dictionary;
  const map = new Map<string, string>(WORDS.map(([ja, en]) => [normalizeJa(ja), en]));
  for (const [ja, en] of Object.values(ONEPIECE_NAMES)) {
    const key = normalizeJa(ja);
    if (key.length >= 2 && hasJapanese(key) && !map.has(key)) map.set(key, en);
  }
  return (dictionary = [...map].sort((left, right) => right[0].length - left[0].length));
}

/** 英語の名前。例: Official Card Sleeves 9 Sugar (10 Sleeves)。日本語が残れば空 */
export function englishSupplyName(type: SupplyType, name: string) {
  let rest = normalizeJa(supplyBaseName(name)).replace(/^ONE PIECE\s*カードゲーム\s*/, "").replace(/^カードスリーブ (?=BASE SHOP)/, "");
  const found: string[] = [];
  // 長い言葉から順に置きかえる。置きかえた英語の中をもう一度見ないように、いったん印にする
  for (const [ja, en] of words()) {
    while (rest.includes(ja)) {
      rest = rest.replace(ja, () => ` \u0001${found.length}\u0002 `);
      found.push(en);
    }
  }
  const english = rest.replace(/\u0001(\d+)\u0002/g, (_, index) => found[Number(index)]).replace(/(vol\.?)\s*(\d)/gi, "Vol.$2")
    .replace(/(Edition Vol\.\d+)\s+Card Sleeves\s/, "$1 ").replace(/\s+-\s*|(?<=Vol\.\d+)-\s*/g, " - ").replace(/\s*-\s*$/, "").replace(/-\s+(?=\()/g, " ")
    .replace(/[（(]\s*/g, " (").replace(/\s*[)）]/g, ") ").replace(/\s+/g, " ").replace(/\s*&\s*/g, " & ").trim();
  if (!english || hasJapanese(english)) return "";
  return type === "sleeve" ? `${english} (10 Sleeves)` : english;
}
