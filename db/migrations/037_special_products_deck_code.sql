-- デッキ販売の商品コードは、店で前から使っている小文字の deck056 の形にする（2026-12-24 ユーザー確認）。
-- ほかの商品コードは今までどおり大文字だけ
ALTER TABLE special_products DROP CONSTRAINT IF EXISTS special_products_code_check;
ALTER TABLE special_products ADD CONSTRAINT special_products_code_check CHECK (code = upper(code) OR code ~ '^deck[0-9-]+$');
