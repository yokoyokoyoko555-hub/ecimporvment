import test from "node:test";
import assert from "node:assert/strict";
import { codeKey, officialImageUrl, officialOtherPageUrl, officialPageUrl, parseBannerImages, parseReleaseDate, parsePageSections, parsePageTitle, sectionProduct, parseProductImages, parseProductList, searchProducts, type OfficialProduct } from "../lib/onepiece-products";

// 公式サイトの商品一覧（2026-12 時点の作り。古い弾は .php、新しい弾は .html）
const LIST = "<ul><li class=\"linkListColBox\" data-cat=\"boosters\">\n                    <a href=\"https://www.onepiece-cardgame.com/products/boosters/op07.php\" class=\"linkListColItem\">\n                      <div class=\"linkListColThumb\">\n                        <img class=\"lazy\" src=\"/renewal/images/common/thumbnail/img_thumbnail_sq.webp\" data-src=\"https://www.onepiece-cardgame.com/renewal/images/products/boosters/op07/img_item01.webp?_=3f9e53c67934c577870a75b0d69f05bc\" alt=\"\">\n                      </div>\n                      <div class=\"linkListColDetail\">\n                                                  <div class=\"linkListColHead\">\n                                                          <span class=\"linkListColCat\">ブースター</span>\n                                                                                                              </div>\n                                                <h4 class=\"linkListColTitle\">ブースターパック 500年後の未来【OP-07】</h4>\n                                                  <p class=\"linkListColDate\"><span class=\"head\">発売日</span><time class=\"newsDate\" datetime=\"2024-02-24\">2024.02.24(土)</time></p>\n                                                                          <p class=\"linkListColPrice\"><span class=\"head\">メーカー希望小売価格</span><span class=\"data\">220円(税込)</span></p>\n                                              </div>\n                    </a>\n                                          <a class=\"linkListColBtn\" href=\"https://www.onepiece-cardgame.com/cardlist/?series=550107\">収録カード</a>\n                                      </li><li class=\"linkListColBox\" data-cat=\"decks\">\n                    <a href=\"https://www.onepiece-cardgame.com/products/decks/st13.php\" class=\"linkListColItem\">\n                      <div class=\"linkListColThumb\">\n                        <img class=\"lazy\" src=\"/renewal/images/common/thumbnail/img_thumbnail_sq.webp\" data-src=\"https://www.onepiece-cardgame.com/renewal/images/products/decks/st13/img_item01.webp?_=3f9e53c67934c577870a75b0d69f05bc\" alt=\"\">\n                      </div>\n                      <div class=\"linkListColDetail\">\n                                                  <div class=\"linkListColHead\">\n                                                          <span class=\"linkListColCat\">デッキ</span>\n                                                                                                              </div>\n                                                <h4 class=\"linkListColTitle\">アルティメットデッキ 3兄弟の絆【ST-13】</h4>\n                                                  <p class=\"linkListColDate\"><span class=\"head\">発売日</span><time class=\"newsDate\" datetime=\"2023-12-23\">2023.12.23(土)</time></p>\n                                                                          <p class=\"linkListColPrice\"><span class=\"head\">メーカー希望小売価格</span><span class=\"data\">3,190円(税込)</span></p>\n                                              </div>\n                    </a>\n                                          <a class=\"linkListColBtn\" href=\"https://www.onepiece-cardgame.com/cardlist/?series=550013\">収録カード</a>\n                                      </li></ul><a class=\"filterColBtn filterColBtnAll is-current\" href=\"?subcategory=all&amp;page=1\" data-cat=\"all\">すべての商品</a><a class=\"pagerColPrev\" href=\"?subcategory=all&amp;page=11\"></a><a href=\"?subcategory=all&amp;page=1\" class=\"pageBtn \">1</a><a href=\"?page=16\">16</a>";
// 新しい弾の商品ページの写真（パック画像・BOX画像。ロゴは使わない）
const PAGE = "<img src=\"/renewal/images/common/logo_op.png\" alt=\"ONE PIECE CARD GAME\">\n<img src=\"/renewal/images/common/logo_op.png\" alt=\"ONE PIECE CARD GAME\">\n<img src=\"/onepiececg/bccard/jp/product/2026/11/09/i7XZcCpeS4tT6KAC/logo_product.webp\" alt=\"ブースターパック 神の支配【OP-18】\">\n<img src=\"/onepiececg/bccard/jp/products/2026/09/17/uqpcLANBkRtwZ4GX/img_item01.webp\" alt=\"『ブースターパック 神の支配【OP-18】』のパック画像\">\n<img class=\"lazy\" src=\"/renewal/images/common/thumbnail/img_thumbnail_sq.webp\" data-src=\"/onepiececg/bccard/jp/products/2026/09/17/uqpcLANBkRtwZ4GX/img_item01.webp\" alt=\"『ブースターパック 神の支配【OP-18】』のパック画像\">\n<img class=\"lazy\" src=\"/renewal/images/common/thumbnail/img_thumbnail_sq.webp\" data-src=\"/onepiececg/bccard/jp/products/2026/09/17/QjwF7NsILAlRtyFx/img_item02.webp\" alt=\"『ブースターパック 神の支配【OP-18】』のBOX画像\">";

test("公式サイトの商品一覧から、弾のコード・名前・発売日・希望小売価格・パックの写真を読む", () => {
  const { products, lastPage } = parseProductList(LIST);
  assert.equal(lastPage, 16);
  const op07 = products.find((product) => codeKey(product.code) === "OP07");
  assert.ok(op07);
  assert.equal(op07.name, "500年後の未来");
  assert.equal(op07.url, "https://www.onepiece-cardgame.com/products/boosters/op07.php");
  assert.equal(op07.releaseDate, "2024-02-24");
  assert.equal(op07.msrp, "220円(税込)");
  assert.match(op07.thumbnail ?? "", /^https:\/\/www\.onepiece-cardgame\.com\/renewal\/images\/products\/boosters\/op07\/img_item01\.webp/);
  assert.ok(products.some((product) => codeKey(product.code) === "ST13"));
});

test("新しい弾の商品ページは BOX の写真を先に、パックの写真を次に。ロゴは使わない", () => {
  const urls = parseProductImages(PAGE, "https://www.onepiece-cardgame.com/products/op18.html");
  assert.deepEqual(urls, [
    "https://www.onepiece-cardgame.com/onepiececg/bccard/jp/products/2026/09/17/QjwF7NsILAlRtyFx/img_item02.webp",
    "https://www.onepiece-cardgame.com/onepiececg/bccard/jp/products/2026/09/17/uqpcLANBkRtwZ4GX/img_item01.webp",
  ]);
});

test("弾のコードは書き方が違っても同じものとして比べる", () => {
  assert.equal(codeKey("OP-07"), codeKey("op07"));
  assert.equal(codeKey("ＯＰ－０７"), "OP07");
});

const product = (title: string, category: OfficialProduct["category"]): OfficialProduct => ({
  category, code: "", title, name: title, url: `https://www.onepiece-cardgame.com/products/${encodeURIComponent(title)}.html`,
  thumbnail: null, releaseDate: null, msrp: null,
});

test("言葉で探す: 全部の言葉を含む商品。種類で公式サイトの分け方をしぼる。記号や空白の違いは気にしない", () => {
  const products = [
    product("オフィシャルカードスリーブ 17", "others"),
    product("リミテッドカードスリーブ スタンダードオレンジシルバー", "others"),
    product("プレミアムカードコレクション -6 assort vol.2-", "others"),
    product("ブースターパック 神の支配【OP-18】", "boosters"),
  ];
  assert.deepEqual(searchProducts(products, "スリーブ 17", ["others"]).map((p) => p.title), ["オフィシャルカードスリーブ 17"]);
  assert.equal(searchProducts(products, "スリーブ", ["others"]).length, 2);
  assert.deepEqual(searchProducts(products, "6assort", ["others"]).map((p) => p.title), ["プレミアムカードコレクション -6 assort vol.2-"]);
  assert.deepEqual(searchProducts(products, "神の支配", ["others"]), []);
  assert.equal(searchProducts(products, "神の支配", ["boosters", "decks"]).length, 1);
  assert.equal(parseProductList(LIST).products.find((p) => codeKey(p.code) === "OP07")?.category, "boosters");
});

test("貼り付けた URL は公式サイトの商品ページだけ使う", () => {
  assert.equal(officialPageUrl(" https://www.onepiece-cardgame.com/products/sleeve047.html?x=1 "), "https://www.onepiece-cardgame.com/products/sleeve047.html");
  assert.equal(officialPageUrl("https://www.onepiece-cardgame.com/products/other/sleeve001.php"), "https://www.onepiece-cardgame.com/products/other/sleeve001.php");
  assert.equal(officialPageUrl("https://example.com/products/sleeve047.html"), null);
  assert.equal(officialPageUrl("https://www.onepiece-cardgame.com/cardlist/"), null);
  assert.equal(officialPageUrl("スリーブ"), null);
  assert.equal(parsePageTitle("<title>オフィシャルカードスリーブ 17 | ONE PIECEカードゲーム公式サイト</title>"), "オフィシャルカードスリーブ 17");
  assert.equal(parsePageTitle("<title>ブースターパック 500年後の未来 − PRODUCTS｜ONE PIECE</title>"), "ブースターパック 500年後の未来");
});

test("商品ページ以外の公式サイトのページ: URL と見出しの番号を読み、商品ページ・ほかのサイトは対象にしない", () => {
  assert.deepEqual(officialOtherPageUrl("https://www.onepiece-cardgame.com/events/fanfest-2026.html"), { url: "https://www.onepiece-cardgame.com/events/fanfest-2026.html", section: null });
  assert.deepEqual(officialOtherPageUrl("https://www.onepiece-cardgame.com/events/fanfest-2026.html?x=1#section-7"), { url: "https://www.onepiece-cardgame.com/events/fanfest-2026.html", section: 7 });
  assert.equal(officialOtherPageUrl("https://www.onepiece-cardgame.com/products/op18.html"), null);
  assert.equal(officialOtherPageUrl("https://example.com/events/fanfest-2026.html"), null);
  assert.equal(officialOtherPageUrl("ファンフェスタ"), null);
});

test("商品ページ以外のページを見出しごとに分け、写真のある見出しだけを商品の候補にする（アプリのボタン・上下の飾りは外す）", () => {
  const html = `<img src="/renewal/images/common/logo_op.png" alt="">
<h2 class="pageTit">ファンフェスタ2026</h2>
<h3>イベント参加方法</h3>
<h4>ONE PIECEカードゲームファンフェスタセット2026</h4><p><img src="/onepiececg/bccard/jp/news/2026/10/16/a/set_sample.webp" alt=""></p>
<h4>当選発表</h4><img src="/onepiececg/bccard/system/apple_jp.png?_=" alt="App Store">
<h4>ブースターパック 神の支配【OP-18】</h4><img class="lazy" data-src="/onepiececg/bccard/jp/news/2026/12/03/b/OP18.webp" src="/x.png">
<div class="footerBnr"><img src="/onepiececg/bccard/jp/bnr.webp"></div>`;
  const page = "https://www.onepiece-cardgame.com/events/fanfest-2026.html";
  const sections = parsePageSections(html, page);
  assert.deepEqual(sections.map((section) => [section.index, section.title, section.images.length]), [
    [1, "ONE PIECEカードゲームファンフェスタセット2026", 1],
    [3, "ブースターパック 神の支配【OP-18】", 1],
  ]);
  assert.equal(sections[0].images[0], "https://www.onepiece-cardgame.com/onepiececg/bccard/jp/news/2026/10/16/a/set_sample.webp");
  const set = sectionProduct(sections[0], page);
  assert.deepEqual([set.name, set.code, set.url], ["ONE PIECEカードゲームファンフェスタセット2026", "", `${page}#section-1`]);
  const box = sectionProduct(sections[1], page);
  assert.deepEqual([box.name, box.code], ["神の支配", "OP-18"]);
});

// 新しい作りの商品ページの上の大きな絵（2026-12 時点の OP-18 のページから。ほかの写真は略）
const HERO = `<header><img src="/renewal/images/common/logo_op.png" alt="ONE PIECE CARD GAME"></header>
<section class="mvCol is-black">
  <div class="mvColBg"><picture><source media="(min-width: 1100px)" srcset="/onepiececg/bccard/jp/products/2026/09/17/tqTLZ2Nuwe1t4z05/bg_mv.jpg"><img src="/onepiececg/bccard/jp/products/2026/09/17/tqTLZ2Nuwe1t4z05/bg_mv.jpg" alt=""></picture></div>
  <p class="mvColTag"><span>OP-18</span>ブースターパック</p>
  <div class="mvColHead"><div class="mvColHeadInner">
    <h2 class="mvColLogo"><img src="/onepiececg/bccard/jp/product/2026/11/09/i7XZcCpeS4tT6KAC/logo_product.webp" alt="ブースターパック 神の支配【OP-18】"></h2>
    <div class="mvColPkg"><img src="/onepiececg/bccard/jp/products/2026/09/17/uqpcLANBkRtwZ4GX/img_item01.webp" alt="『ブースターパック 神の支配【OP-18】』のパック画像"></div>
    <div class="mvColDate"><p class="text text-date">2026年11月21日[土]発売</p></div>
  </div></div>
  <div class="mvColImg"><img src="/onepiececg/bccard/jp/products/2026/09/17/5QaRrm0qPipzIQfF/mv.webp" alt=""></div>
</section>
<img src="/onepiececg/bccard/jp/product/2026/10/28/Zj649bpxftev9HBg/OP18-001.webp" alt="『OP18-001 カルー』のカード画像">`;
// 発売前の弾のページ（OP-19）: 上の大きな絵がなく、写真（ピロー・BOX）だけ
const UPCOMING = `<title>ブースターパック 応答せよ、世界【OP-19】 | ONE PIECEカードゲーム公式サイト</title>
<div class="sliderColMain"><img class="lazy" src="/renewal/images/common/thumbnail/img_thumbnail_sq.webp" data-src="/onepiececg/bccard/jp/products/2026/11/02/n6BUrgF00qf19Z1x/img_item02.webp" alt="『ブースターパック 応答せよ、世界【OP-19】』のBOX画像">
<img class="lazy" src="/renewal/images/common/thumbnail/img_thumbnail_sq.webp" data-src="/onepiececg/bccard/jp/products/2026/11/02/oPSwPhu3lpoImOVy/img_item01.webp" alt="『ブースターパック 応答せよ、世界【OP-19】』のピロー画像"></div>
<div class="detailColData">
                      <dl>
                        <dt>発売日</dt>
                        <dd>2027年2月27日(土)</dd>
                      </dl>
                      <dl>
                        <dt>メーカー希望小売価格</dt>
                        <dd>1パック 220円(税込)</dd>
                      </dl></div>`;

test("商品ページの上の大きな絵から、キービジュアル・弾のロゴ・パッケージと発売日を取る", () => {
  const found = parseBannerImages(HERO, "https://www.onepiece-cardgame.com/products/op18.html");
  const base = "https://www.onepiece-cardgame.com/onepiececg/bccard/jp";
  assert.deepEqual(found, {
    title: "ブースターパック 神の支配【OP-18】",
    releaseDate: "2026-11-21",
    art: `${base}/products/2026/09/17/5QaRrm0qPipzIQfF/mv.webp`,
    logo: `${base}/product/2026/11/09/i7XZcCpeS4tT6KAC/logo_product.webp`,
    pack: `${base}/products/2026/09/17/uqpcLANBkRtwZ4GX/img_item01.webp`,
  });
});

test("発売前の弾のページはパッケージ（ピロー）と発売日だけ。キービジュアル・ロゴは空", () => {
  const found = parseBannerImages(UPCOMING, "https://www.onepiece-cardgame.com/products/op19.html");
  assert.equal(found.title, "ブースターパック 応答せよ、世界【OP-19】");
  assert.equal(found.art, null);
  assert.equal(found.logo, null);
  assert.equal(found.releaseDate, "2027-02-27");
  assert.equal(found.pack, "https://www.onepiece-cardgame.com/onepiececg/bccard/jp/products/2026/11/02/oPSwPhu3lpoImOVy/img_item01.webp");
});

test("中継してよいのは公式サイトの写真の置き場所だけ", () => {
  const ok = "https://www.onepiece-cardgame.com/onepiececg/bccard/jp/products/2026/09/17/5QaRrm0qPipzIQfF/mv.webp";
  assert.equal(officialImageUrl(ok), ok);
  assert.equal(officialImageUrl(`${ok}?_=1`), ok);
  assert.equal(officialImageUrl("http://www.onepiece-cardgame.com/onepiececg/a.webp"), null);
  assert.equal(officialImageUrl("https://www.onepiece-cardgame.com.evil.example/onepiececg/a.webp"), null);
  assert.equal(officialImageUrl("https://www.onepiece-cardgame.com:8443/onepiececg/a.webp"), null);
  assert.equal(officialImageUrl("https://www.onepiece-cardgame.com/products/op18.html"), null);
  assert.equal(officialImageUrl("https://www.onepiece-cardgame.com/onepiececg/../admin/a.webp"), null);
  assert.equal(officialImageUrl("not a url"), null);
});

test("発売日は上の大きな絵、商品の情報（新しい作り・古い弾の作り）の順に読む。日まで決まっていなければ空", () => {
  assert.equal(parseReleaseDate(HERO), "2026-11-21");
  assert.equal(parseReleaseDate(UPCOMING), "2027-02-27");
  assert.equal(parseReleaseDate('<div class="prodStatusBox">\n<h4 class="prodStatusTit">発売日</h4>\n<div class="prodStatusContents">2024.02.24(土)</div>'), "2024-02-24");
  assert.equal(parseReleaseDate("<dl><dt>発売日</dt><dd>2027年春予定</dd></dl>"), null);
  assert.equal(parseReleaseDate("<p>2/24(土)発売の『500年後の未来』</p>"), null);
});

