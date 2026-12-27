import { customsFor, TYPES, type ShopifyItem, type ShopifySettings } from "./shopify-csv";

// 海外の店（Shopify）の Admin API（GraphQL）。admin-torecabinks と同じ連携アプリ（Binks Stock Sync）の鍵を使い、
// 24時間で切れるトークンを client_credentials で取り直す。鍵は環境変数（.env.example）
export const SHOPIFY_API_VERSION = "2026-10";

export class ShopifyApiError extends Error {}

const env = (name: string) => process.env[name]?.trim() || "";
export const shopifyReady = () => ["SHOPIFY_SHOP", "SHOPIFY_CLIENT_ID", "SHOPIFY_CLIENT_SECRET", "SHOPIFY_LOCATION_ID"].every((name) => env(name));

let cached: { token: string; expiresAt: number } | null = null;

async function accessToken(request: typeof fetch) {
  if (cached && cached.expiresAt > Date.now()) return cached.token;
  const response = await request(`https://${env("SHOPIFY_SHOP")}.myshopify.com/admin/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: env("SHOPIFY_CLIENT_ID"), client_secret: env("SHOPIFY_CLIENT_SECRET") }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new ShopifyApiError(`Shopifyのトークンを取れません（${response.status}）。SHOPIFY_CLIENT_ID・SHOPIFY_CLIENT_SECRET を確認してください`);
  const data = (await response.json()) as { access_token: string; expires_in: number };
  cached = { token: data.access_token, expiresAt: Date.now() + (Number(data.expires_in) - 300) * 1000 };
  return cached.token;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
// 待ち時間（テストでは 0 にする）
export const retryWait = { ms: 1000 };

// 混んでいる・一時的に落ちている（Shopify が受け付けていない）ので、待てばやり直せる応答
const BUSY = new Set([429, 503]);
// 途中で切れた応答。読むだけの問い合わせならやり直す。商品を作る・変える（mutation）は、
// Shopify 側ではもう済んでいるかもしれないので、二重にしないようやり直さない
const BROKEN = new Set([500, 502, 504]);
const isMutation = (query: string) => /^\s*mutation\b/.test(query);

/**
 * GraphQL を呼んで data を返す。呼び出しが多すぎる（THROTTLED・429）・一時的に落ちている（503）ときは少し待ってやり直す。
 * 読むだけの問い合わせは、500・502・504・通信の失敗でもやり直す。最大4回
 */
export async function shopifyGraphql<T>(query: string, variables: Record<string, unknown> = {}, request: typeof fetch = fetch): Promise<T> {
  const MAX = 4;
  // 権限が足りないと言われたら、トークンを 1 回だけ取り直す（権限はトークンを取った時点のもの。
  // アプリに権限を足しても、ためておいた古いトークンには入っていない。最大 24 時間使い続けてしまうため）
  let renewed = false;
  for (let attempt = 1; ; attempt += 1) {
    const wait = () => sleep(attempt * retryWait.ms);
    let response: Response;
    try {
      response = await request(`https://${env("SHOPIFY_SHOP")}.myshopify.com/admin/api/${SHOPIFY_API_VERSION}/graphql.json`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": await accessToken(request) },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(60_000),
      });
    } catch (error) {
      if (error instanceof ShopifyApiError) throw error;
      if (!isMutation(query) && attempt < MAX) { await wait(); continue; }
      throw new ShopifyApiError(`Shopifyにつながりません: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (response.status === 401 && attempt === 1) { cached = null; continue; }
    if (attempt < MAX && (BUSY.has(response.status) || (BROKEN.has(response.status) && !isMutation(query)))) {
      const after = Number(response.headers.get("Retry-After"));
      await (after > 0 ? sleep(Math.min(after, 10) * retryWait.ms) : wait());
      continue;
    }
    if (!response.ok) throw new ShopifyApiError(`Shopifyがエラーを返しました（${response.status}）`);
    const body = (await response.json()) as { data?: T; errors?: { message: string; extensions?: { code?: string } }[] };
    const errors = body.errors ?? [];
    if (errors.some((error) => error.extensions?.code === "THROTTLED") && attempt < MAX) {
      await wait();
      continue;
    }
    if (errors.length) {
      const denied = errors.some((error) => error.extensions?.code === "ACCESS_DENIED");
      // 権限がないときは Shopify は何もしていないので、商品を作る・変える問い合わせでもやり直してよい
      if (denied && !renewed) { renewed = true; cached = null; continue; }
      throw new ShopifyApiError(denied ? `Shopifyの連携アプリに権限がありません: ${errors[0].message}` : errors.map((error) => error.message).join(" / ").slice(0, 300));
    }
    return body.data as T;
  }
}

/** Shopify の商品（productSet）の形。CSV の「Shopify用CSV」と「税関用CSV」を1つにしたもの */
export function toProductSetInput(item: ShopifyItem, settings: ShopifySettings, locationId: string) {
  const { hsCode, origin } = customsFor(item, settings);
  const alt = item.title.slice(0, 125);
  return {
    handle: item.handle,
    title: item.title,
    descriptionHtml: item.description,
    vendor: settings.vendor,
    productType: TYPES[item.kind],
    tags: item.tags.split(",").map((tag) => tag.trim()).filter(Boolean),
    status: settings.status === "active" ? "ACTIVE" : "DRAFT",
    files: item.images.map((url) => ({ originalSource: url, contentType: "IMAGE", alt })),
    productOptions: [{ name: "Title", values: [{ name: "Default Title" }] }],
    variants: [{
      optionValues: [{ optionName: "Title", name: "Default Title" }],
      sku: item.code,
      price: item.price,
      inventoryPolicy: "DENY",
      inventoryItem: {
        tracked: true,
        requiresShipping: true,
        measurement: { weight: { value: Math.max(1, Math.round(item.weight)), unit: "GRAMS" } },
        ...(hsCode ? { harmonizedSystemCode: hsCode } : {}),
        ...(origin ? { countryCodeOfOrigin: origin } : {}),
      },
      inventoryQuantities: [{ locationId: `gid://shopify/Location/${locationId.replace(/\D/g, "")}`, name: "available", quantity: item.qty }],
    }],
  };
}

type UserErrors = { userErrors: { field?: string[]; message: string }[] };

type SkuNode = { sku: string | null; product: { id: string; handle: string } };

/**
 * 検索で見つかった中から、SKU が完全に同じ商品だけを返す（大文字・小文字は区別しない）。
 * Shopify の検索は「-」などで区切って探すので、OP01001-01 で OP01001-01dmg が見つかることがある
 */
export function sameSku(nodes: SkuNode[], code: string) {
  const want = code.trim().toLowerCase();
  return nodes.find((node) => (node.sku || "").trim().toLowerCase() === want)?.product;
}

// オンラインストアの販売チャネルは変わらないので、1回取ったら覚えておく（商品ごとに問い合わせない）
let onlineStoreCache: { id: string } | null = null;
export const forgetOnlineStore = () => { onlineStoreCache = null; };

async function onlineStore(request: typeof fetch) {
  if (onlineStoreCache) return onlineStoreCache;
  const publications = await shopifyGraphql<{ publications: { nodes: { id: string; name: string }[] } }>(
    "{publications(first:20){nodes{id name}}}", {}, request,
  );
  const online = publications.publications.nodes.find((node) => /online store|オンラインストア/i.test(node.name));
  if (online) onlineStoreCache = { id: online.id };
  return online ?? null;
}

/**
 * 商品を1つ Shopify に作り、オンラインストアに出す。同じ SKU の商品がもうあれば作らない（二重にしない）。
 * 結果: created（作った）/ exists（もうあった）。オンラインストアに出せなかったときは published: false と理由
 */
export async function registerShopifyProduct(item: ShopifyItem, settings: ShopifySettings, request: typeof fetch = fetch) {
  const found = await shopifyGraphql<{ productVariants: { nodes: SkuNode[] } }>(
    "query($q:String!){productVariants(first:10,query:$q){nodes{sku product{id handle}}}}",
    { q: `sku:"${item.code.replace(/"/g, "")}"` }, request,
  );
  const existing = sameSku(found.productVariants.nodes, item.code);
  if (existing) return { result: "exists" as const, id: existing.id, handle: existing.handle, published: true, note: "" };

  const created = await shopifyGraphql<{ productSet: UserErrors & { product: { id: string; handle: string } | null } }>(
    "mutation($input:ProductSetInput!){productSet(input:$input,synchronous:true){product{id handle} userErrors{field message}}}",
    { input: toProductSetInput(item, settings, env("SHOPIFY_LOCATION_ID")) }, request,
  );
  const errors = created.productSet.userErrors;
  if (errors.length || !created.productSet.product) throw new ShopifyApiError(errors.map((error) => error.message).join(" / ") || "商品を作れませんでした");
  const product = created.productSet.product;

  // CSV の「Published on online store」と同じく、オンラインストアに出す（連携アプリに write_publications が要る）
  try {
    const online = await onlineStore(request);
    if (!online) return { result: "created" as const, ...product, published: false, note: "オンラインストアの販売チャネルが見つかりません" };
    const published = await shopifyGraphql<{ publishablePublish: UserErrors }>(
      "mutation($id:ID!,$input:[PublicationInput!]!){publishablePublish(id:$id,input:$input){userErrors{field message}}}",
      { id: product.id, input: [{ publicationId: online.id }] }, request,
    );
    const publishErrors = published.publishablePublish.userErrors;
    return { result: "created" as const, ...product, published: !publishErrors.length, note: publishErrors.map((error) => error.message).join(" / ") };
  } catch (error) {
    return { result: "created" as const, ...product, published: false, note: error instanceof Error ? error.message : String(error) };
  }
}
