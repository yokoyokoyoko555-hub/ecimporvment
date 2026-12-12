# ecimporvment

トレーディングカード商品登録支援システム。メーカー公式サイトから新商品のカード情報・画像を取得し、画面で確認・編集して、おちゃのこネット商品CSV・スマレジ商品CSV・商品画像ZIPを出力する。詳しい設計は [SYSTEM_DESIGN.md](SYSTEM_DESIGN.md)。

## 使い方

`npm install` → `npm run db:migrate` → `npm run dev`（Next.js）。テストは `npm test`、型チェックは `npm run typecheck`。

## 作り方・技術メモ

- Next.js 15 / React 19 / PostgreSQL（pg）/ cheerio（スクレイピング）/ iconv-lite（CSV文字コード）/ jszip（画像ZIP）。
- メーカーごとの差異は「取得アダプター」で吸収し、共通の商品マスターへ正規化してからCSVを生成する。
- 出力順は `lib/product-sort.ts`（デジモンは P2 → P1 → 通常、それぞれレアリティ順 → カード番号順）。おちゃのこは公開状態「表示」で直接登録すればCSVの行順（商品番号の小さい順）で一覧に並ぶので、CSVは表示したい順のまま出す。「準備中」で入れて後から公開すると、公開した順で並びが崩れる。
- 「海外EC（Shopify）」（`/shopify`）の変換は `lib/shopify-csv.ts`。URL handle は「型番-商品番号」なので、同じ商品は取り込み直しても同じになる。在庫数の列は、Shopify の在庫の拠点が1つのときだけ使える。バリエーション商品・JANコードは未対応。越境EC全体の計画は `~/projects/binx-global`。
