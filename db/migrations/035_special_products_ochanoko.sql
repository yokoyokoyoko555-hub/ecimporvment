-- PSA・未開封品をおちゃのこ用にも書き出したとき（任意。2026-12-18）
ALTER TABLE special_products ADD COLUMN IF NOT EXISTS ochanoko_exported_at timestamptz;
