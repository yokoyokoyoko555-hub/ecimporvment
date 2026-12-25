import Link from "next/link";
import "./guide.css";

// 使い方: 商品の種類ごとに、どこで何をするかを順番に並べる（2026-12-18）。
// 「どこで」は色で分ける。自動で動く手順は「自動」の印を付ける
type Place = "CardFlow" | "おちゃのこ" | "スマレジ" | "admin" | "Shopify";
type Step = { place: Place; title: string; text: string; auto?: boolean; optional?: boolean };
type Flow = { id: string; title: string; lead: string; link: { href: string; label: string }; steps: Step[]; notes: string[] };

const PLACE_CLASS: Record<Place, string> = {
  CardFlow: "placeCardflow", "おちゃのこ": "placeOchanoko", "スマレジ": "placeSmaregi", admin: "placeAdmin", Shopify: "placeShopify",
};

const flows: Flow[] = [
  {
    id: "single",
    title: "シングル（新しい弾・スタートデッキ）",
    lead: "おちゃのこ・スマレジ・admin・Shopify の4つに入れて、在庫と価格をつなげます。",
    link: { href: "/imports/new", label: "取込を始める" },
    steps: [
      { place: "CardFlow", title: "取り込む", text: "「取込」→「新規取込」で、公式サイトのカードリストの URL を入れます。公式にパラレルがまだ載っていないときは、ティアワンメディアのカードリストの URL（パラレル込み）を使います。間違えて取り込んだときは「削除」で消して、取り込み直せます。どちらにも載っていないカード（パラレルなど）は、取込の画面の「カードを追加」で、その弾に手で足します（商品コードの枝番は続きから付きます）。" },
      { place: "CardFlow", title: "確かめて直す", text: "通常版とパラレル、名前、レアリティ、販売価格、商品コードを確かめます。赤い印（重なり・未入力・画像なし）をなくします。" },
      { place: "CardFlow", title: "書き出す", text: "「出力」で、画像の ZIP・おちゃのこ用 CSV・スマレジ用 CSV を書き出します。3つとも同じ商品コードです。" },
      { place: "おちゃのこ", title: "画像と商品を入れる", text: "先に画像の ZIP を画像管理に入れてから、商品 CSV を取り込みます。" },
      { place: "スマレジ", title: "商品を入れる", text: "スマレジ用 CSV を取り込みます。" },
      { place: "admin", title: "CSV を入れる", text: "おちゃのこから商品 CSV（商品番号が付いたもの）を、スマレジから商品 CSV を書き出して、admin の「CSV 取り込み」に入れます。商品番号と商品コードで、自動でひもづきます。" },
      { place: "Shopify", title: "Shopify に作って連携する", auto: true, text: "admin がおちゃのこの CSV で新しい商品を見つけると、英語名を付けて Shopify に作り、admin の価格と在庫を送ります。作れなかった商品（英語名が決まらないなど）は、admin の「Shopify 連携」の画面と Discord に出ます。" },
      { place: "Shopify", title: "メニューと並び順", text: "新しい弾のときだけ、Shopify の左のメニューと一覧の並び順を Claude に頼みます。" },
    ],
    notes: [
      "作れなかった商品は「海外EC（Shopify）」で直して「Shopifyに登録」を押し、admin の「Shopify 連携」のボタンを押します。",
    ],
  },
  {
    id: "psa",
    title: "PSA 鑑定品",
    lead: "1枚ずつ別の商品です。商品コードは「PSA-鑑定番号」で、あとから変えられません。",
    link: { href: "/psa", label: "PSA の画面へ" },
    steps: [
      { place: "CardFlow", title: "鑑定番号で調べて登録する", text: "「PSA」で鑑定番号を入れて「PSAで調べる」を押すと、グレード・型番・カード名と、鑑定番号などをぼかした表・裏の写真が入ります。販売価格と原価を入れて「登録して次へ」。" },
      { place: "CardFlow", title: "写真を確かめる", text: "鑑定番号・バーコード・QR コードが隠れているか見ます。ずれていたら「外す」で外して、自分で撮った写真を足します。" },
      { place: "CardFlow", title: "まとめて登録する", text: "「スマレジ・admin・Shopifyに一括登録」のボタンがあるときは、選んで押すだけで、スマレジの商品・admin の店頭在庫と原価・Shopify の商品（公開と在庫の連携まで）が入ります。下の「スマレジ」「Shopify」「admin」の手順はいりません（おちゃのこに出すときだけ、おちゃのこ用CSV）。" },
      { place: "スマレジ", title: "商品を入れる", text: "選んで「スマレジ用CSV」を書き出し、スマレジに取り込みます。" },
      { place: "Shopify", title: "Shopify に登録する", text: "選んで「Shopifyに登録」を押します（写真・価格・HS コード・原産国まで入ります）。鍵が設定されていないときは「Shopify用CSV」と「Shopifyの税関用CSV」を取り込みます。" },
      { place: "おちゃのこ", title: "おちゃのこにも出す", optional: true, text: "出すときだけ「おちゃのこ用CSV」を押します。写真の ZIP を画像管理に入れてから、CSV を取り込みます。" },
      { place: "admin", title: "CSV を入れて在庫を入れる", text: "スマレジから商品 CSV を書き出して admin の「CSV 取り込み」に入れ（おちゃのこにも出したなら、おちゃのこの CSV も）、店頭在庫を 1 にします。" },
      { place: "admin", title: "Shopify とつなぐ", text: "admin の「Shopify 連携」のボタンを押すと、商品コードでひもづいて、価格と在庫の連携が始まります。売り切れたら Shopify と商品一覧から自動で消えます。" },
    ],
    notes: ["鑑定番号は Shopify の URL と説明には出しません（商品コードだけ）。PSA の無料の鍵は1日25回（1枚で2回）までです。"],
  },
  {
    id: "sealed",
    title: "未開封品（BOX・カートン・ファイル・スリーブ・デッキ販売・プレイマット）",
    lead: "種類は登録のときに選びます。商品コード（例: BOX-OP18）はあとから変えられません。",
    link: { href: "/sealed", label: "未開封品の画面へ" },
    steps: [
      { place: "CardFlow", title: "登録する", text: "「未開封品」で種類を選び、公式サイトの商品ページのリンクか、弾の名前・コード（例: 神の支配・OP-18）を入れて「取得」を押します（候補が出たら選びます）。弾のコード・名前・英語名・発売日・写真が入ります。間違いがあれば、または公式サイトにない商品は「間違いがあれば直す」を開いて直します。取れないときは「写真を追加」でアップロードします。販売価格・原価・数を入れて登録します。" },
      { place: "CardFlow", title: "まとめて登録する", text: "「スマレジ・admin・Shopifyに一括登録」のボタンがあるときは、選んで押すだけで、スマレジ・admin（店頭在庫と原価）・Shopify（公開と在庫の連携まで）に入ります。下の「スマレジ」「Shopify」「admin」の手順はいりません。ファイル・スリーブ・プレイマットは HS コードがないと Shopify には出しません。" },
      { place: "スマレジ", title: "商品を入れる", text: "選んで「スマレジ用CSV」を書き出し、スマレジに取り込みます。" },
      { place: "Shopify", title: "Shopify に登録する", text: "選んで「Shopifyに登録」を押します。鍵が設定されていないときは「Shopify用CSV」と「Shopifyの税関用CSV」を取り込みます。" },
      { place: "おちゃのこ", title: "おちゃのこにも出す", optional: true, text: "出すときだけ「おちゃのこ用CSV」を押します。写真の ZIP を画像管理に入れてから、CSV を取り込みます。" },
      { place: "admin", title: "CSV を入れて在庫を入れる", text: "スマレジから商品 CSV を書き出して admin の「CSV 取り込み」に入れ（おちゃのこにも出したなら、おちゃのこの CSV も）、店頭在庫を入れます。" },
      { place: "admin", title: "Shopify とつなぐ", text: "admin の「Shopify 連携」のボタンを押すと、商品コードでひもづいて、価格と在庫の連携が始まります。" },
    ],
    notes: [],
  },
];

export default function GuidePage() {
  return (
    <>
      <header className="topline">
        <div>
          <div className="eyebrow">Guide</div>
          <h1>使い方</h1>
          <p className="subtitle">商品の種類ごとに、どこで何をするかの順番です。</p>
        </div>
      </header>

      <nav className="guideTabs" aria-label="商品の種類">
        {flows.map((flow) => <a key={flow.id} href={`#${flow.id}`}>{flow.title}</a>)}
      </nav>
      <div className="guideLegend">
        {(Object.keys(PLACE_CLASS) as Place[]).map((place) => <span key={place} className={`place ${PLACE_CLASS[place]}`}>{place}</span>)}
        <span className="autoMark">自動</span><span className="optionalMark">必要なときだけ</span>
      </div>

      {flows.map((flow) => (
        <section className="card guideFlow" id={flow.id} key={flow.id}>
          <div className="guideFlowHead">
            <div>
              <h2>{flow.title}</h2>
              <p>{flow.lead}</p>
            </div>
            <Link className="button secondary" href={flow.link.href}>{flow.link.label}</Link>
          </div>
          <ol className="flowChart">
            {flow.steps.map((step, index) => (
              <li key={step.title + index} className={step.optional ? "optional" : undefined}>
                <span className="stepNumber">{index + 1}</span>
                <div className="flowBox">
                  <div className="flowTags">
                    <span className={`place ${PLACE_CLASS[step.place]}`}>{step.place}</span>
                    {step.auto ? <span className="autoMark">自動</span> : null}
                    {step.optional ? <span className="optionalMark">必要なときだけ</span> : null}
                  </div>
                  <h3>{step.title}</h3>
                  <p>{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
          {flow.notes.map((note) => <p className="guideFlowNote" key={note}>{note}</p>)}
        </section>
      ))}

      <section className="card guideFlow">
        <h2>困ったとき</h2>
        <p className="guideFlowNote">取り込みに失敗したときは、その取込に出るエラーを見て、やり直すか削除して取り込み直します。商品コード・商品名・カテゴリなどの自動の決まりは「設定」で変えられます。</p>
      </section>
    </>
  );
}
