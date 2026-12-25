import { createHmac, timingSafeEqual } from "node:crypto";
import { shopifyGraphql, shopifyReady } from "./shopify-api";
import { describeResult, ensureSetCollections } from "./shopify-set-collections";

// 海外の店（Shopify）の一覧の並び替え（2026-12-18）。
// 並びは binx-global の store/sort_products.py と同じ決まり: 売り切れは一番後ろ → レアリティの高い順 → 型番順。傷ありは同じカードの後ろ。
// 決まりを変えるときは、sort_products.py も同じに直す。
// - 在庫が変わると Shopify が知らせ（Webhook）を送ってくるので、その商品が入っている一覧だけ、ずれた商品を動かす
// - 知らせの取りこぼしに備えて、毎晩すべての手動並びの一覧を並べ直す

export type SortProduct = {
  id: string;
  handle: string;
  productType: string;
  tags: string[];
  totalInventory: number;
  variants?: { nodes: { sku: string | null }[] };
};

// 高い順。OP-18 の国内の並び（手で整えてあるもの）に合わせた。ドン!!カードとリーダーは最後
const RARITIES = [
  "red super parallel", "super parallel", "sp", "treasure rare", "leader parallel", "parallel", "promo",
  "sec", "sr", "r", "uc", "c", "full art", "foil", "reprint", "", "leader", "l",
];
const SERIES = ["OP", "EB", "PRB", "ST", "P"];

type Key = (number | string | boolean)[];

function naturalParts(text: string): Key {
  const out: Key = [];
  for (const part of text.split(/(\d+)/).filter(Boolean)) {
    if (/^\d+$/.test(part)) out.push(0, Number(part), "");
    else out.push(1, 0, part);
  }
  return out;
}

/** 並べる順のキー（sort_products.py の rank と同じ） */
export function rankKey(product: SortProduct): Key[] {
  const tags = new Set(product.tags.map((tag) => tag.toLowerCase()));
  const firstSku = product.variants?.nodes?.[0]?.sku;
  const sku = (firstSku || product.handle).toUpperCase();
  const base = sku.replace(/[-_]?DMG$/, "");
  let rarity: number;
  if (product.productType === "Sealed Product") rarity = -2; // 未開封 BOX は先頭
  else if (product.productType !== "Single Card") rarity = -1; // PSA 鑑定品は BOX の次
  else if (tags.has("don!! card")) rarity = tags.has("gold") ? 100 : tags.has("parallel") || tags.has("super parallel") ? 101 : 102;
  else {
    const found = RARITIES.findIndex((name) => tags.has(name));
    rarity = found >= 0 ? found : RARITIES.indexOf("");
  }
  let card: Key = [99, 0, 0, ""];
  for (const tag of [...product.tags].sort()) {
    const match = /^([A-Za-z]+)(\d*)-(\d{3,4}[A-Za-z]?)$/.exec(tag);
    if (!match) continue;
    const series = match[1].toUpperCase();
    card = [SERIES.includes(series) ? SERIES.indexOf(series) : 98, Number(match[2] || 0), Number(/^\d+/.exec(match[3])![0]), match[3]];
    break;
  }
  return [[product.totalInventory <= 0], [rarity], card, naturalParts(base), [base !== sku], [product.handle]];
}

function compareKey(a: Key, b: Key): number {
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    const x = a[i], y = b[i];
    if (x === y) continue;
    if (typeof x === "string" && typeof y === "string") return x < y ? -1 : 1; // Python と同じ、文字コード順
    return Number(x) < Number(y) ? -1 : 1;
  }
  return a.length - b.length;
}

export function compareProducts(a: SortProduct, b: SortProduct): number {
  const ka = rankKey(a), kb = rankKey(b);
  for (let i = 0; i < ka.length; i += 1) {
    const c = compareKey(ka[i], kb[i]);
    if (c) return c;
  }
  return 0;
}

/**
 * 今の並び（ID の列）を want に変える、なるべく少ない移動。
 * 正しい順のまま並んでいる一番長い列（LIS）はそのままにし、残りを want の順に、want で1つ前の商品のすぐ後ろへ動かす。
 * 移動は前から順に当てる（Shopify の collectionReorderProducts と同じ）
 */
export function planMoves(current: string[], want: string[]): { id: string; newPosition: number }[] {
  const target = new Map(want.map((id, index) => [id, index]));
  const seq = current.filter((id) => target.has(id)).map((id) => target.get(id)!);
  // LIS（目標の位置が増えていく一番長い列）
  const tails: number[] = [], tailIdx: number[] = [], prev = new Array<number>(seq.length).fill(-1);
  seq.forEach((value, i) => {
    let lo = 0, hi = tails.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (tails[mid] < value) lo = mid + 1; else hi = mid; }
    tails[lo] = value; tailIdx[lo] = i; prev[i] = lo > 0 ? tailIdx[lo - 1] : -1;
  });
  const stay = new Set<number>();
  for (let i = tailIdx[tails.length - 1] ?? -1; i >= 0; i = prev[i]) stay.add(seq[i]);

  const list = [...current];
  const moves: { id: string; newPosition: number }[] = [];
  want.forEach((id, t) => {
    if (stay.has(t)) return;
    const from = list.indexOf(id);
    if (from >= 0) list.splice(from, 1);
    const position = t === 0 ? 0 : list.indexOf(want[t - 1]) + 1;
    list.splice(position, 0, id);
    moves.push({ id, newPosition: position });
  });
  return moves;
}

const PRODUCTS = `query($id:ID!,$c:String){collection(id:$id){products(first:250,after:$c){
  nodes{id handle productType tags totalInventory variants(first:1){nodes{sku}}} pageInfo{hasNextPage endCursor}}}}`;

async function collectionProducts(id: string) {
  const out: SortProduct[] = [];
  let after: string | null = null;
  for (;;) {
    const data: { collection: { products: { nodes: SortProduct[]; pageInfo: { hasNextPage: boolean; endCursor: string } } } | null } =
      await shopifyGraphql(PRODUCTS, { id, c: after });
    if (!data.collection) return out;
    out.push(...data.collection.products.nodes);
    if (!data.collection.products.pageInfo.hasNextPage) return out;
    after = data.collection.products.pageInfo.endCursor;
  }
}

async function waitJob(job: { id: string; done: boolean } | null) {
  const deadline = Date.now() + 180_000;
  while (job && !job.done) {
    if (Date.now() > deadline) throw new Error(`並べ替えが3分で終わりません: ${job.id}`);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    job = (await shopifyGraphql<{ job: { id: string; done: boolean } }>("query($id:ID!){job(id:$id){id done}}", { id: job.id })).job;
  }
}

/** 手動並びの一覧を1つ並べ直す。動かした数を返す */
export async function sortCollection(id: string): Promise<number> {
  const current = await collectionProducts(id);
  const want = [...current].sort(compareProducts).map((product) => product.id);
  const moves = planMoves(current.map((product) => product.id), want);
  for (let i = 0; i < moves.length; i += 250) {
    const data = await shopifyGraphql<{ collectionReorderProducts: { job: { id: string; done: boolean } | null; userErrors: { message: string }[] } }>(
      "mutation($id:ID!,$m:[MoveInput!]!){collectionReorderProducts(id:$id,moves:$m){job{id done} userErrors{field message}}}",
      { id, m: moves.slice(i, i + 250).map((move) => ({ id: move.id, newPosition: String(move.newPosition) })) },
    );
    const errors = data.collectionReorderProducts.userErrors;
    if (errors.length) throw new Error(errors.map((error) => error.message).join(" / "));
    await waitJob(data.collectionReorderProducts.job);
  }
  return moves.length;
}

/** 手動並びの一覧をすべて並べ直す（毎晩） */
export async function sortAllCollections() {
  const ids: string[] = [];
  let after: string | null = null;
  for (;;) {
    const data: { collections: { nodes: { id: string; sortOrder: string }[]; pageInfo: { hasNextPage: boolean; endCursor: string } } } =
      await shopifyGraphql("query($c:String){collections(first:250,after:$c){nodes{id sortOrder} pageInfo{hasNextPage endCursor}}}", { c: after });
    ids.push(...data.collections.nodes.filter((c) => c.sortOrder === "MANUAL").map((c) => c.id));
    if (!data.collections.pageInfo.hasNextPage) break;
    after = data.collections.pageInfo.endCursor;
  }
  let moved = 0;
  for (const id of ids) moved += await sortCollection(id);
  return { collections: ids.length, moved };
}

// ---- 在庫が変わったときの知らせ（Webhook） ----

export const WEBHOOK_TOPICS = ["INVENTORY_LEVELS_UPDATE", "PRODUCTS_CREATE"] as const;
export const WEBHOOK_PATH = "/api/shopify/webhooks";

/** Shopify からの本物の知らせか（連携アプリのシークレットで署名を確かめる） */
export function validWebhook(rawBody: string, hmacHeader: string | null, secret = process.env.SHOPIFY_CLIENT_SECRET?.trim() || "") {
  if (!secret || !hmacHeader) return false;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest();
  const given = Buffer.from(hmacHeader, "base64");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** 知らせから、並べ直す商品の ID を出す */
export function productRefFromWebhook(topic: string, body: { inventory_item_id?: number; admin_graphql_api_id?: string }) {
  if (topic === "inventory_levels/update" && body.inventory_item_id) return { inventoryItem: `gid://shopify/InventoryItem/${body.inventory_item_id}` };
  if (topic === "products/create" && body.admin_graphql_api_id) return { product: body.admin_graphql_api_id };
  return null;
}

// 知らせはまとめて来る（admin が在庫を一度に送るなど）ので、少しためてから、関係する一覧を1回ずつ並べ直す。
// Next.js の窓口と毎晩の処理で同じものを使うよう globalThis に置く
type Queue = { items: Set<string>; products: Set<string>; timer: NodeJS.Timeout | null; running: boolean };
const queue: Queue = ((globalThis as { __shopifySortQueue?: Queue }).__shopifySortQueue ??= { items: new Set(), products: new Set(), timer: null, running: false });
const DEBOUNCE_MS = 20_000;

export function enqueueSort(ref: { inventoryItem?: string; product?: string }) {
  if (ref.inventoryItem) queue.items.add(ref.inventoryItem);
  if (ref.product) queue.products.add(ref.product);
  if (!queue.timer) queue.timer = setTimeout(() => { queue.timer = null; void flushQueue(); }, DEBOUNCE_MS);
}

const COLLECTIONS_OF = `query($ids:[ID!]!){nodes(ids:$ids){
  ... on InventoryItem{variant{product{collections(first:50){nodes{id sortOrder}}}}}
  ... on Product{collections(first:50){nodes{id sortOrder}}}}}`;

async function flushQueue() {
  if (queue.running) { if (!queue.timer) queue.timer = setTimeout(() => { queue.timer = null; void flushQueue(); }, DEBOUNCE_MS); return; }
  queue.running = true;
  const ids = [...queue.items, ...queue.products];
  const created = [...queue.products];
  queue.items.clear(); queue.products.clear();
  // 新しく作られた商品が新しい弾なら、その弾の一覧とメニューを作る（SHOPIFY_SET_COLLECTIONS が on のときだけ）
  if (created.length)
    await ensureSetCollections({ productIds: created, sort: sortCollection })
      .then((r) => { const line = describeResult(r); if (line) console.log("[Shopify弾の一覧]", line); })
      .catch((e) => console.error("[Shopify弾の一覧] 失敗（毎晩もう一度見ます）", e));
  try {
    const collections = new Set<string>();
    for (let i = 0; i < ids.length; i += 100) {
      type Node = { variant?: { product: { collections: { nodes: { id: string; sortOrder: string }[] } } | null } | null; collections?: { nodes: { id: string; sortOrder: string }[] } } | null;
      const data = await shopifyGraphql<{ nodes: Node[] }>(COLLECTIONS_OF, { ids: ids.slice(i, i + 100) });
      for (const node of data.nodes) {
        const list = node?.collections?.nodes ?? node?.variant?.product?.collections.nodes ?? [];
        for (const c of list) if (c.sortOrder === "MANUAL") collections.add(c.id);
      }
    }
    let moved = 0;
    for (const id of collections) moved += await sortCollection(id);
    if (moved) console.log(`[Shopify並べ替え] 知らせ ${ids.length} 件 → 一覧 ${collections.size} 個で ${moved} 件動かした`);
  } catch (error) {
    console.error("[Shopify並べ替え] 失敗（毎晩の並べ直しで直ります）", error);
  } finally {
    queue.running = false;
  }
}

/** この CardFlow の URL（知らせの送り先） */
export function publicBaseUrl() {
  const url = process.env.CARDFLOW_URL?.trim() || (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : "");
  return url.replace(/\/$/, "");
}

/** Shopify に知らせの送り先を登録する（なければ作る。送り先が変わっていたら作り直す） */
export async function ensureWebhooks() {
  const base = publicBaseUrl();
  if (!base) return "CARDFLOW_URL がないので登録しない";
  const uri = `${base}${WEBHOOK_PATH}`;
  const existing = await shopifyGraphql<{ webhookSubscriptions: { nodes: { id: string; topic: string; uri: string }[] } }>(
    "query($t:[WebhookSubscriptionTopic!]){webhookSubscriptions(first:50,topics:$t){nodes{id topic uri}}}", { t: WEBHOOK_TOPICS },
  );
  const done: string[] = [];
  for (const topic of WEBHOOK_TOPICS) {
    const mine = existing.webhookSubscriptions.nodes.filter((w) => w.topic === topic);
    if (mine.some((w) => w.uri === uri)) continue;
    for (const old of mine.filter((w) => w.uri.endsWith(WEBHOOK_PATH))) {
      await shopifyGraphql("mutation($id:ID!){webhookSubscriptionDelete(id:$id){userErrors{message}}}", { id: old.id });
    }
    const data = await shopifyGraphql<{ webhookSubscriptionCreate: { userErrors: { message: string }[] } }>(
      "mutation($t:WebhookSubscriptionTopic!,$w:WebhookSubscriptionInput!){webhookSubscriptionCreate(topic:$t,webhookSubscription:$w){webhookSubscription{id} userErrors{field message}}}",
      { t: topic, w: { uri, format: "JSON" } },
    );
    const errors = data.webhookSubscriptionCreate.userErrors;
    if (errors.length) throw new Error(`${topic}: ${errors.map((e) => e.message).join(" / ")}`);
    done.push(topic);
  }
  return done.length ? `登録した: ${done.join(", ")}` : "登録済み";
}

// ---- 毎晩の並べ直し ----

const NIGHTLY_HOUR_JST = 3;
type Nightly = { started: boolean; lastDate: string };
const nightly: Nightly = ((globalThis as { __shopifySortNightly?: Nightly }).__shopifySortNightly ??= { started: false, lastDate: "" });

/** サーバーが起きたときに1回呼ぶ（instrumentation.ts）。知らせの登録と、毎晩3時（日本時間）の並べ直し */
export function startShopifySortSchedule() {
  if (nightly.started || !shopifyReady()) return;
  nightly.started = true;
  setTimeout(() => {
    ensureWebhooks().then((r) => console.log("[Shopify並べ替え] 知らせ:", r)).catch((e) => console.error("[Shopify並べ替え] 知らせの登録に失敗", e));
  }, 30_000);
  setInterval(() => {
    const jst = new Date(Date.now() + 9 * 3600_000);
    const date = jst.toISOString().slice(0, 10);
    if (jst.getUTCHours() !== NIGHTLY_HOUR_JST || nightly.lastDate === date) return;
    nightly.lastDate = date;
    sortAllCollections()
      .then((r) => console.log(`[Shopify並べ替え] 毎晩: 一覧 ${r.collections} 個で ${r.moved} 件動かした`))
      .catch((e) => console.error("[Shopify並べ替え] 毎晩の並べ直しに失敗", e));
    ensureWebhooks().catch((e) => console.error("[Shopify並べ替え] 知らせの登録に失敗", e));
    ensureSetCollections({ sort: sortCollection })
      .then((r) => { const line = describeResult(r); if (line) console.log("[Shopify弾の一覧] 毎晩:", line); })
      .catch((e) => console.error("[Shopify弾の一覧] 毎晩の確認に失敗", e));
  }, 5 * 60_000);
}
