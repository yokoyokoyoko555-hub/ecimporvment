-- 未開封の「ファイル」「その他」（スリーブ・プレイマットなど）は、カードの HS コード（9504.40）が合わないので、1つずつ入れる
ALTER TABLE special_products ADD COLUMN IF NOT EXISTS hs_code text NOT NULL DEFAULT '';
