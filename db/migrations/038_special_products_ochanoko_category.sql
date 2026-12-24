-- 未開封の「その他」は、おちゃのこのカテゴリ・サブカテゴリを1つずつ入れる（2026-12-24 ユーザー決定）。ほかの種類は空のまま（自動で決める）
ALTER TABLE special_products ADD COLUMN IF NOT EXISTS ochanoko_category text NOT NULL DEFAULT '';
ALTER TABLE special_products ADD COLUMN IF NOT EXISTS ochanoko_subcategory text NOT NULL DEFAULT '';
