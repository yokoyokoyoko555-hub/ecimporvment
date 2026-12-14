import { DEFAULT_SHOPIFY_SETTINGS, FIXED_SHOPIFY_SETTINGS, type ShopifySettings } from "@/lib/shopify-csv";

export const STORAGE_KEY = "cardflow.shopify.settings.v3";
// 傷ありを出さない・HSコードが空の初期値だった版。この2つ以外の設定だけ引き継ぐ
const V2_STORAGE_KEY = "cardflow.shopify.settings.v2";
// 在庫の初期値が「国内に1枚残す・海外は1枚まで」だった版。在庫以外の設定だけ引き継ぐ
const OLD_STORAGE_KEY = "cardflow.shopify.settings";
// 最初の版の初期値。実際の状態より良く見えるので、残っていたら今の初期値に置きかえる
const OLD_CONDITIONS = ["A (Near Mint)", "A- (Minor wear)"];

/** 「海外EC（Shopify）」の画面で、このブラウザに保存した変換の設定 */
export function loadSettings(): ShopifySettings {
  const settings = { ...DEFAULT_SHOPIFY_SETTINGS };
  try {
    const saved = JSON.parse(
      localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(V2_STORAGE_KEY) ?? localStorage.getItem(OLD_STORAGE_KEY) ?? "{}",
    ) as Record<string, unknown>;
    if (localStorage.getItem(STORAGE_KEY) === null) {
      delete saved.skipDamaged;
      if (!saved.hsCode) delete saved.hsCode;
      if (localStorage.getItem(V2_STORAGE_KEY) === null) {
        delete saved.maxQty;
        delete saved.keepBack;
      }
    }
    for (const key of Object.keys(settings) as (keyof ShopifySettings)[])
      if (typeof saved[key] === typeof settings[key] && !OLD_CONDITIONS.includes(String(saved[key])))
        if (!(FIXED_SHOPIFY_SETTINGS as readonly string[]).includes(key)) Object.assign(settings, { [key]: saved[key] });
  } catch {
    // 読めないときは初期値を使う
  }
  return settings;
}

export function saveFile(name: string, content: BlobPart) {
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
