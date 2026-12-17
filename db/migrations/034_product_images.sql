-- 未開封品などの写真（公式サイトから取り込んだもの・アップロードしたもの）。
-- Shopify が CSV の取り込みのときにこの URL から写真を取りにくるので、URL は推測できない文字列にする
CREATE TABLE IF NOT EXISTS product_images (
  id text PRIMARY KEY,
  source text NOT NULL, -- official（公式サイト）/ upload（アップロード）
  source_url text,      -- 公式サイトの元の写真の URL（同じ写真を二重に保存しない）
  data bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS product_images_source_url ON product_images (source_url) WHERE source_url IS NOT NULL;
