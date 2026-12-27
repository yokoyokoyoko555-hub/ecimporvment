import { z } from "zod";

export const PASSWORD_MIN = 10;

export const loginIdSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._-]{3,50}$/, "ログインIDは半角の英数字と . _ - で、3〜50文字にしてください");
export const nameSchema = z.string().trim().min(1, "名前を入力してください").max(50, "名前は50文字までです");
export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN, `パスワードは${PASSWORD_MIN}文字以上にしてください`)
  .max(128, "パスワードは128文字までです");

/** ログイン後の移動先。外部のサイトへ飛ばされないように、このサイトの中だけを許す */
export function safeNextPath(value: string | null | undefined) {
  if (!value || !value.startsWith("/") || /[\\\u0000-\u001f]/.test(value)) return "/";
  const base = "http://cardflow.invalid";
  try {
    const url = new URL(value, base);
    if (url.origin !== base || url.pathname.startsWith("/login") || url.pathname.startsWith("/api/")) return "/";
    return url.pathname + url.search;
  } catch {
    return "/";
  }
}

// /api/shopify/convert は admin-torecabinks が呼ぶ。ログインの代わりに合言葉（CARDFLOW_API_TOKEN）を窓口の中で確かめる
// /api/shopify/webhooks は Shopify が呼ぶ。ログインの代わりに署名（SHOPIFY_CLIENT_SECRET）を窓口の中で確かめる
const PUBLIC_PATHS = new Set(["/login", "/api/health", "/api/auth/login", "/api/auth/setup", "/api/shopify/convert", "/api/shopify/webhooks", "/api/psa/lookup-for-admin"]);
/** ログインしていなくても開けるのは、ここに書いたものだけ（/api/shopify/convert・/api/psa/lookup-for-admin は合言葉 CARDFLOW_API_TOKEN で通す） */
// ぼかしたあとの PSA の写真は、Shopify が取りにくるのでログインなしで開ける（推測できない URL）
// 未開封品などの写真（product_images）も同じ
const PUBLIC_PATTERNS = [/^\/api\/psa-images\/[0-9a-f]{32}\.jpg$/, /^\/api\/product-images\/[0-9a-f]{32}\.jpg$/];
// ファイルを受け取る窓口。middleware（ログインの確認）を通すと、ネット越しにゆっくり届く 1MB を超えるような
// ファイルで Next.js 15.5 が壊れる（Response body object should not be disturbed or locked → HTTP 500）。
// middleware の対象から外し、ログインは窓口の中で requireUser() で確かめる。足すときは middleware.ts の matcher にも足す
export const UPLOAD_PATHS = [
  "/api/banners/generate",
  "/api/banners/shopify-slides",
  "/api/special-products/images",
  "/api/settings/product-codes/import",
  "/api/converters/ochanoko-to-smaregi",
] as const;
export const isPublicPath = (pathname: string) => PUBLIC_PATHS.has(pathname) || PUBLIC_PATTERNS.some((pattern) => pattern.test(pathname));
