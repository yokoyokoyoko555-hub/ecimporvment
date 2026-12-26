import test from "node:test";
import assert from "node:assert/strict";
import { applySlide, bannerImageName, classifyImage, parseThemeJson, readSlides, suggestTarget, type HeaderGroup } from "../lib/shopify-theme-banner";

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
