-- PSA のケースの写真（鑑定番号・バーコード・QR をぼかしたもの）。Shopify が CSV の取り込みのときにこの URL から写真を取りにくる
CREATE TABLE IF NOT EXISTS psa_images (
  id text PRIMARY KEY, -- 推測できない文字列（URL に鑑定番号を出さない）
  cert_number text NOT NULL,
  side text NOT NULL CHECK (side IN ('front','back')),
  data bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cert_number, side)
);
