-- 未開封品の「まとめて取得」（2026-12-29）: admin・スマレジ・おちゃのこにもうある商品（前から売っている未開封 BOX など）につなぐ印。
-- 印のある商品は、おちゃのこの既存の商品コードをそのまま使い、スマレジ用・おちゃのこ用の CSV には入れない（二重に作らない）。
-- 「スマレジ・admin・Shopifyに一括登録」では、admin が同じ商品コードの商品を使い、Shopify だけ出す
ALTER TABLE special_products ADD COLUMN IF NOT EXISTS existing_product boolean NOT NULL DEFAULT false;
