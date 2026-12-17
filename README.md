# ecimporvment

トレーディングカード商品登録支援システム。メーカー公式サイトから新商品のカード情報・画像を取得し、画面で確認・編集して、おちゃのこネット商品CSV・スマレジ商品CSV・商品画像ZIPを出力する。詳しい設計は [SYSTEM_DESIGN.md](SYSTEM_DESIGN.md)。

## 使い方

`npm install` → `npm run db:migrate` → `npm run dev`（Next.js）。テストは `npm test`、型チェックは `npm run typecheck`。

## 作り方・技術メモ

- Next.js 15 / React 19 / PostgreSQL（pg）/ cheerio（スクレイピング）/ iconv-lite（CSV文字コード）/ jszip（画像ZIP）。
- メーカーごとの差異は「取得アダプター」で吸収し、共通の商品マスターへ正規化してからCSVを生成する。
- 出力順は `lib/product-sort.ts`（デジモンは P2 → P1 → 通常、それぞれレアリティ順 → カード番号順）。おちゃのこは公開状態「表示」で直接登録すればCSVの行順（商品番号の小さい順）で一覧に並ぶので、CSVは表示したい順のまま出す。「準備中」で入れて後から公開すると、公開した順で並びが崩れる。
- 「海外EC（Shopify）」（`/shopify`）の変換は `lib/shopify-csv.ts`。URL handle は「型番-商品番号」なので、同じ商品は取り込み直しても同じになる。在庫数の列は、Shopify の在庫の拠点が1つのときだけ使える。バリエーション商品・JANコードは未対応。越境EC全体の計画は `~/projects/binx-global`。
- 「PSA」（`/psa`）と「未開封品」（`/sealed`。BOX・カートン・ファイル・その他を1つの画面で扱い、種類は登録のときに選ぶ）は同じ部品（`app/special-products/`）で、PSA 鑑定品・未開封 BOX を登録し、スマレジ用（7列・CP932）と Shopify 用の CSV を出す。おちゃのこ用（任意。`app/api/special-products/ochanoko`）は、写真の ZIP（画像管理に先に入れる。CardFlow の写真は DB から読む。PSA は鑑定番号を出さないように `psa-<登録の番号>.jpg`、ほかは商品コードの名前。もとからおちゃのこにある写真はそのファイル名のまま）と商品 CSV（新しい商品として。カテゴリは PSA鑑定品・未開封BOX・未開封カートン・ファイル・その他未開封品、サブカテゴリは「神の支配 OP-18」の形。2026-12-18 決定）。商品コード（`PSA-鑑定番号`、`BOX-OP18`。カートンは `CTN-`、ファイルは `FILE-`、その他は `ETC-`、日本語版以外は `-EN` など、シュリンクなしは `-NS`）がスマレジの商品コード・Shopify の SKU・在庫管理（admin-torecabinks）のひもづけの鍵なので、書き出したあとは変えられない。スマレジの部門IDは種類で決まっていて画面では入れない（PSA 19、BOX・カートン 16、ファイル 17、その他 20。`lib/special-products.ts` の `SMAREGI_DEPARTMENTS`）。英語名・タグ・税関用 CSV は `lib/shopify-csv.ts` を通す。弾の英語名は `lib/onepiece-sets.ts`（新しい弾が出たら足す）。
- 未開封品の写真: ワンピースは、弾のコードの横の「公式サイトから取る」か、「公式サイトで探す」（言葉で探して候補から選ぶ／公式サイトの商品ページの URL を貼る）で、公式サイトの商品一覧（`lib/onepiece-products.ts`。一覧は6時間覚えておく）から名前（空のときだけ）・発売日・希望小売価格と、写真（新しい弾は BOX・パック、古い弾はパック）を取る。言葉で探す範囲は種類で分ける（BOX・カートン → 公式サイトのブースター・デッキ、ファイル・その他 → 公式サイトの「その他」。スリーブ・プレイマット・プレミアムカードコレクションなど弾のコードがない商品はこちら）。取れなかったときや、他のゲーム・ファイル・その他は「写真を追加」でアップロードする。どちらの写真も JPEG（長い辺 2000px まで）にして表 `product_images` に保存し、ログインなしで開ける推測できない URL（`/api/product-images/<32桁>.jpg`）を写真の欄に入れる（Shopify が CSV の取り込みのときに取りにくる。PSA の写真と同じ形）。公式サイトの写真は元の URL ごとに一度だけ保存する。写真の欄の下に小さく並べ、「代表にする」「外す」ができる。
- 「Shopifyに登録」（PSA・未開封品）: 環境変数 `SHOPIFY_SHOP`・`SHOPIFY_CLIENT_ID`・`SHOPIFY_CLIENT_SECRET`・`SHOPIFY_LOCATION_ID`（admin-torecabinks と同じ連携アプリ Binks Stock Sync の値）があれば、Shopify 用 CSV と税関用 CSV の代わりに、Admin API（`lib/shopify-api.ts`、productSet）で直接作る。SKU・価格・在庫・重さ・HS コード・原産国・写真を一度に入れる。同じ SKU の商品が Shopify にあれば作らない。作ったらオンラインストアに出す（連携アプリに `read_publications,write_publications` が要る。ないと作るだけで、画面に理由を出す）。在庫連携は、そのあと admin の「Shopify 連携」でひもづける。鍵がなければ今までどおり CSV のボタンを出す。
- admin から変換（`/api/shopify/convert`、`lib/shopify-convert-api.ts`）: admin-torecabinks がおちゃのこの CSV を取り込んだとき、新しい商品番号の行だけを送ってくる。「海外EC（Shopify）」の画面と同じ決まり（訳・手直し）で Shopify の商品（productSet の形）にして返し、作るのは admin（在庫0でも作る・公開。数と価格は admin が送る）。サプライ・デッキ販売・オリパ・NARUTO、おちゃのこで非公開、確認が必要な商品（英語名が決まらないなど）は作らずに理由を返す。ログインの代わりに合言葉 `CARDFLOW_API_TOKEN`（32文字以上、admin と同じ値）で通す。
- 「PSA」の「鑑定番号をPSAで調べる」は、PSA 公式 API を使う（`lib/psa.ts`）。鍵は developer.collectors.com のアプリの鍵（`PSA_API_TOKEN`、`x-api-key` で送る）。窓口は `https://api.collectors.com/v1/developer/certificate/{鑑定番号}`（写真は `?sections=imaging`。写真の応答の形は仕様書にないので、URL を探して front/back の名前で表・裏を決める。取れないときは画面とログに形だけ出す）。PSA の登録画面は鑑定番号・販売価格・原価・写真だけを出し、PSA から入る項目（グレード・型番・カード名・特徴・ゲーム・言語）は画面に出さない。「商品名を手で直す」には日本語と英語の商品名だけを置き、PSA で調べられなかったときは自動で開く（両方入れればグレードやカード名なしでも登録できる）。重さは初期値、商品コードは自動。海外の価格は販売価格と同じ（overseas_price は使わない）。窓口の場所が変わったら `PSA_API_BASE`。なければ使えないだけで、手入力はできる。無料の鍵は1日25回まで（1枚でラベルと写真の2回）。英語の商品名は「ラベルの名前 PSA グレード」を入れる。写真は PSA の表・裏を取り、鑑定番号・バーコード・QR コードを `lib/psa-image.ts` でぼかして `psa_images` に保存し、推測できない URL（`/api/psa-images/<32桁>.jpg`、ログインなしで開ける）で Shopify に渡す。ぼかす場所は写真に対する割合で決めているので、ずれたら `MASKS` を直す。鑑定番号は Shopify の説明と URL（handle）にも出さない（SKU の `PSA-鑑定番号` だけは在庫連携の鍵なので残る）。送るのは鑑定番号だけ。PSA の規約（2023-08-24版）で、使えるのは自社で売る商品の確認だけなので、応答をためない・一覧にして公開しない・社外の人に使わせない（別の店にこの機能を提供しない）。アカウントは1社1つ。型番は、公式の英語名とラベルの名前が合うときだけ自動で入れる。
- ワンピースの英語名は、型番から公式の英語名を引く（`lib/onepiece-names.ts`、公式の日本語・英語カードリストから自動生成）。新しい弾が英語の公式リストに載ったら `npx tsx scripts/fetch-onepiece-names.ts` で作り直す（数分、ページごとに2秒あける）。型番のカードと商品名が違うとき、公式リストに型番がないときは「要確認」に出る。`P-001` や `ST1-01` は他のゲームとも重なるので、カテゴリがワンピースの商品だけに使う。
- ログイン: `middleware.ts` が画面と API をすべて止め、ログインなしで使えるものだけを `lib/auth-rules.ts` の `PUBLIC_PATHS` に書く。新しい画面や API は、何もしなくてもログインが必要になる。
- 最初の管理者: 環境変数 `SETUP_CODE` を入れて `/login` を開くと作れる。1人でもアカウントがあれば使えないので、作り終えたら変数は消してよい。2人目からは「アカウント」画面で管理者が作る。
- 管理者が全員パスワードを忘れたときは、DB で直すしかない。管理者は2人以上にしておく。
