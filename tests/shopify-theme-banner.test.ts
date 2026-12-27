import test from "node:test";
import assert from "node:assert/strict";
import { applySlide, bannerImageName, removeSlide, reorderSlides, classifyImage, parseThemeJson, readSlides, suggestTarget, type HeaderGroup } from "../lib/shopify-theme-banner";

const slide = (image: string, link = "/") => ({ type: "slide", settings: { image: `shopify://shop_images/${image}`, heading: "", text: "", link } });
const group = (images: string[]): HeaderGroup => ({
  name: "Header",
  type: "header",
  sections: {
    header: { type: "binks-header", settings: {} },
    slider: { type: "binks-slider", settings: {}, blocks: Object.fromEntries(images.map((image, i) => [`b${i}`, slide(image)])), block_order: images.map((_, i) => `b${i}`) },
  },
  order: ["header", "slider"],
});

test("見分け: CardFlow が入れた弾・YouTube の画像と、それ以外（店の案内）", () => {
  assert.deepEqual(classifyImage("shopify://shop_images/cardflow-set-st-37-1700.jpg"), { kind: "set", code: "ST-37", stamp: 1700 });
  assert.deepEqual(classifyImage("shopify://shop_images/cardflow-youtube-1800_abc.jpg").kind, "other");
  assert.deepEqual(classifyImage("shopify://shop_images/cardflow-youtube-1800.jpg"), { kind: "youtube", code: "", stamp: 1800 });
  assert.equal(classifyImage("shopify://shop_images/binks-slide-mascot.jpg").kind, "other");
  assert.equal(bannerImageName("set", "OP-19", 5), "cardflow-set-op-19-5.jpg");
  assert.equal(bannerImageName("youtube", "", 5), "cardflow-youtube-5.jpg");
});

test("Shopify が先頭に付けるコメントを外して読む", () => {
  const parsed = parseThemeJson(`/* auto-generated */\n${JSON.stringify(group(["a.jpg"]))}`);
  assert.equal(readSlides(parsed)[0].image, "shopify://shop_images/a.jpg");
});

test("差し替え先: 同じ弾 → 弾が3枚なら一番古い → 足りなければ弾の先頭に足す。店の案内は選ばない", () => {
  const shop = ["binks-slide-free-declaration.jpg", "binks-hero.jpg"];
  const three = readSlides(group(["cardflow-set-st-38-300.jpg", "cardflow-set-st-37-200.jpg", "cardflow-set-op-18-100.jpg", ...shop]));
  assert.deepEqual(suggestTarget(three, "set", "ST-37"), { mode: "replace", id: "b1" });
  assert.deepEqual(suggestTarget(three, "set", "OP-19"), { mode: "replace", id: "b2" });
  const one = readSlides(group([...shop, "cardflow-set-op-18-100.jpg"]));
  assert.deepEqual(suggestTarget(one, "set", "OP-19"), { mode: "add", index: 2 });
  assert.deepEqual(suggestTarget(readSlides(group(shop)), "set", "OP-19"), { mode: "add", index: 0 });
});

test("差し替え先: YouTube は前の YouTube、なければ弾のあとに足す", () => {
  const withYt = readSlides(group(["cardflow-set-op-18-1.jpg", "cardflow-youtube-2.jpg", "binks-hero.jpg"]));
  assert.deepEqual(suggestTarget(withYt, "youtube"), { mode: "replace", id: "b1" });
  const noYt = readSlides(group(["cardflow-set-op-18-1.jpg", "binks-hero.jpg"]));
  assert.deepEqual(suggestTarget(noYt, "youtube"), { mode: "add", index: 1 });
});

test("差し替え・足す: 見出しと文は空にし、ほかのスライドと順番は残す", () => {
  const base = group(["a.jpg", "b.jpg"]);
  const replaced = applySlide(base, { mode: "replace", id: "b1" }, { image: "shopify://shop_images/new.jpg", link: "/collections/op-19" }, "n1");
  assert.deepEqual(readSlides(replaced).map((s) => [s.id, s.image, s.link]), [["b0", "shopify://shop_images/a.jpg", "/"], ["b1", "shopify://shop_images/new.jpg", "/collections/op-19"]]);
  const added = applySlide(base, { mode: "add", index: 1 }, { image: "shopify://shop_images/new.jpg", link: "" }, "n1");
  assert.deepEqual(readSlides(added).map((s) => s.id), ["b0", "n1", "b1"]);
  assert.equal(readSlides(base).length, 2);
  assert.throws(() => applySlide(base, { mode: "replace", id: "zz" }, { image: "x", link: "" }, "n"), /見つかりません/);
});

test("リンク: /collections/… は店のスライドと同じ shopify:// の形に、外のページはそのまま", async () => {
  const { toThemeLink } = await import("../lib/shopify-theme-banner");
  assert.equal(toThemeLink("/collections/op-19"), "shopify://collections/op-19");
  assert.equal(toThemeLink("/pages/shipping#over-200k"), "shopify://pages/shipping#over-200k");
  assert.equal(toThemeLink("https://www.youtube.com/watch?v=x"), "https://www.youtube.com/watch?v=x");
  assert.equal(toThemeLink(""), "");
});

test("並べ替え: 今のスライドを全部並べた順にする。足りない・余分・重なりは、ほかの人が変えたとみて止める", () => {
  const base = group(["a.jpg", "b.jpg", "c.jpg"]);
  const moved = reorderSlides(base, ["b2", "b0", "b1"]);
  assert.deepEqual(readSlides(moved).map((s) => s.id), ["b2", "b0", "b1"]);
  assert.deepEqual(readSlides(base).map((s) => s.id), ["b0", "b1", "b2"]);
  for (const ids of [["b0", "b1"], ["b0", "b1", "b2", "x"], ["b0", "b0", "b1"], ["b0", "b1", "x"]])
    assert.throws(() => reorderSlides(base, ids), /読み直して/);
  // スライドでないブロックの位置はそのまま
  const withOther = group(["a.jpg", "b.jpg"]);
  withOther.sections.slider.blocks!.t = { type: "text", settings: {} };
  withOther.sections.slider.block_order = ["b0", "t", "b1"];
  assert.deepEqual(reorderSlides(withOther, ["b1", "b0"]).sections.slider.block_order, ["b1", "t", "b0"]);
});

test("消す: ブロックごと外し、ほかのスライドとスライドでないブロックは残す。見つからなければ止める", () => {
  const base = group(["a.jpg", "b.jpg", "c.jpg"]);
  base.sections.slider.blocks!.t = { type: "text", settings: {} };
  base.sections.slider.block_order = ["b0", "t", "b1", "b2"];
  const removed = removeSlide(base, "b1");
  assert.deepEqual(removed.sections.slider.block_order, ["b0", "t", "b2"]);
  assert.equal(removed.sections.slider.blocks!.b1, undefined);
  assert.deepEqual(readSlides(removed).map((s) => s.id), ["b0", "b2"]);
  // もとの形は変えない
  assert.deepEqual(readSlides(base).map((s) => s.id), ["b0", "b1", "b2"]);
  for (const id of ["x", "t", ""]) assert.throws(() => removeSlide(base, id), /読み直して/);
});
