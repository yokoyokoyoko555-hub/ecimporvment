-- 海外向け（Shopify）の商品名に使う、日本語と英語の対応
CREATE TABLE IF NOT EXISTS shopify_translations (
  ja text PRIMARY KEY,
  en text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
