// Shopify のトップのスライドのリンク（押したときに開くページ）。画面（app/banners/shopify-slides.tsx）と送り先の両方で使う

/** テーマのリンクの書き方にする（店のスライドは shopify://collections/… の形。外のページは https:// のまま） */
export function toThemeLink(link: string) {
  const value = link.trim();
  const match = value.match(/^\/(collections|pages|products|blogs)\/(.+)$/);
  return match ? `shopify://${match[1]}/${match[2]}` : value;
}

/** 画面に見せるリンク（shopify://collections/op-18 → /collections/op-18）。toThemeLink の逆 */
export function fromThemeLink(link: string) {
  const match = link.trim().match(/^shopify:\/\/(collections|pages|products|blogs)\/(.+)$/);
  return match ? `/${match[1]}/${match[2]}` : link.trim();
}

/** リンクとして入れられるか。空は「全商品の一覧」（テーマの決まり）。だめなら理由を返す */
export function linkError(link: string) {
  const value = link.trim();
  if (value.length > 500) return "リンク先が長すぎます（500 文字まで）";
  if (value && !/^(\/|https:\/\/|shopify:\/\/)/.test(value)) return "リンク先は / か https:// で始めてください";
  if (/\s/.test(value)) return "リンク先に空白は入れられません";
  return null;
}
