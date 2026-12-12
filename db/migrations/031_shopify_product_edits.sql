-- 海外向け（Shopify）の変換で、商品ごとに直した内容と確認済みの警告
CREATE TABLE IF NOT EXISTS shopify_product_edits (
  key text PRIMARY KEY, -- 型番-商品番号（Shopify の URL handle と同じ）
  ja text NOT NULL, -- 直したときの商品名。変わっていたら手直しを使わない
  title text,
  kind text,
  include boolean,
  confirmed text[] NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now()
);
