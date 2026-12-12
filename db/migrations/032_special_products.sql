-- おちゃのこに出さず、店頭（スマレジ）と海外（Shopify）で売る PSA 鑑定品と未開封 BOX
CREATE TABLE IF NOT EXISTS special_products (
  id bigserial PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('psa','box')),
  code text NOT NULL UNIQUE CHECK (code = upper(code)), -- スマレジの商品コード＝Shopify の SKU
  game text NOT NULL,
  language text NOT NULL,
  name text NOT NULL, -- カード名か弾の名前（日本語）
  name_en text NOT NULL DEFAULT '', -- 弾の英語名（BOX だけ）
  set_code text NOT NULL DEFAULT '',
  card_number text NOT NULL DEFAULT '',
  features text NOT NULL DEFAULT '',
  cert_number text NOT NULL DEFAULT '',
  grade text NOT NULL DEFAULT '',
  box_type text NOT NULL DEFAULT '',
  shrink boolean NOT NULL DEFAULT true,
  title_ja text NOT NULL DEFAULT '', -- 空なら自動の商品名を使う
  title_en text NOT NULL DEFAULT '',
  price integer NOT NULL CHECK (price > 0), -- 店頭の価格（円）
  overseas_price integer CHECK (overseas_price > 0), -- 空なら店頭の価格から計算する
  cost integer CHECK (cost >= 0),
  quantity integer NOT NULL CHECK (quantity >= 0),
  weight integer CHECK (weight > 0),
  images text[] NOT NULL DEFAULT '{}',
  smaregi_exported_at timestamptz,
  shopify_exported_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
