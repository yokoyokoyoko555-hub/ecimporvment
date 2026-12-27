import test from "node:test";
import assert from "node:assert/strict";
import {
  bannerFileName,
  cardLayout,
  defaultTexts,
  groupBannerBatches,
  isFetchableImageUrl,
  pickFeaturedCards,
  plainSetName,
  releaseBadge,
  type BannerCard,
} from "../lib/banner";
import { splitTitle } from "../lib/banner-draw";

const card = (cardNumber: string, rarity: string, isParallel = false, hasImage = true): BannerCard => ({
  id: `${cardNumber}-${rarity}-${isParallel}`,
  cardNumber,
  variationCode: isParallel ? "P1" : "N",
  name: cardNumber,
  rarity,
  isParallel,
  hasImage,
});

test("目立つカードはレア度の高い順で、同じ番号は1枚だけ、写真のないものは選ばない", () => {
  const picked = pickFeaturedCards([
    card("ST38-002", "C"),
    card("ST38-001", "L"),
    card("ST38-001", "リーダーパラレル", true),
    card("ST38-003", "SR"),
    card("ST38-004", "パラレル", true, false),
    card("ST38-005", "パラレル", true),
  ], 3);
  assert.deepEqual(picked.map((item) => `${item.cardNumber} ${item.rarity}`), [
    "ST38-001 リーダーパラレル",
    "ST38-005 パラレル",
    "ST38-003 SR",
  ]);
});

test("弾の名前からコードを外す", () => {
  assert.equal(plainSetName("スタートデッキ 砂漠の王女と海賊たち [ST-37]", "ST-37"), "スタートデッキ 砂漠の王女と海賊たち");
  assert.equal(plainSetName("神の支配【OP-18】", "OP-18"), "神の支配");
  assert.equal(plainSetName("神の支配 OP-18", "OP-18"), "神の支配");
});

test("発売日の札", () => {
  assert.equal(releaseBadge("2026-11-21", "ochanoko"), "2026年11月21日発売");
  assert.equal(releaseBadge("2026-11-21", "shopify"), "Release Nov 21, 2026");
  assert.equal(releaseBadge("", "ochanoko"), "近日発売");
});

test("型ごとの最初の文字", () => {
  const batch = { set_name: "スタートデッキ 砂漠の王女と海賊たち [ST-37]", set_code: "ST-37", source_type: "onepiece" };
  assert.deepEqual(defaultTexts(batch, "ochanoko", "starter", "2026-12-20"), {
    game: "ONE PIECE CARD GAME  スタートデッキ",
    title: "砂漠の王女と海賊たち",
    code: "ST-37",
    badge: "2026年12月20日発売",
  });
  assert.equal(defaultTexts(batch, "shopify", "booster").title, "NEW BOOSTER PACK");
  assert.equal(defaultTexts(batch, "ochanoko", "youtube").badge, "クリックして再生!!");
});

test("カードの並び: 真ん中がいちばん前で大きい", () => {
  const slots = cardLayout(5);
  assert.equal(slots.length, 5);
  const middle = slots[2];
  assert.ok(slots.every((slot) => slot.height <= middle.height && slot.z <= middle.z));
  assert.equal(cardLayout(0).length, 0);
});

test("中継してよい画像の URL", () => {
  assert.equal(isFetchableImageUrl("https://www.onepiece-cardgame.com/images/cardlist/card/ST37-001.png"), true);
  assert.equal(isFetchableImageUrl("http://example.com/a.png"), false);
  assert.equal(isFetchableImageUrl("https://127.0.0.1/a.png"), false);
  assert.equal(isFetchableImageUrl("https://192.168.0.5/a.png"), false);
  assert.equal(isFetchableImageUrl("https://localhost/a.png"), false);
  assert.equal(isFetchableImageUrl(null), false);
});

test("ファイル名と、長い名前の2行分け", () => {
  assert.equal(bannerFileName("ST-37_starter", "ochanoko"), "ST-37_starter_ochanoko.jpg");
  assert.equal(bannerFileName("", "shopify"), "banner_shopify.jpg");
  assert.deepEqual(splitTitle("砂漠の王女と海賊たち"), ["砂漠の王女と", "海賊たち"]);
});

test("白い地を抜く: ふちからつながる白は透明に、絵の内側の白と色は残す。透明のある画像は抜いてあるとみなす", async () => {
  const { removeWhiteBackground, hasTransparentEdge } = await import("../lib/banner-cutout");
  // 5×5: ふちは白、真ん中の 3×3 は赤い枠で、その中心に白
  const width = 5;
  const data = new Uint8ClampedArray(width * width * 4).fill(255);
  for (let y = 1; y <= 3; y++)
    for (let x = 1; x <= 3; x++) {
      const i = (y * width + x) * 4;
      if (x === 2 && y === 2) continue;
      data[i + 1] = 0;
      data[i + 2] = 0;
    }
  assert.equal(hasTransparentEdge(data, width, width), false);
  const cleared = removeWhiteBackground(data, width, width);
  assert.equal(cleared, 16);
  assert.equal(data[3], 0);
  assert.equal(data[(2 * width + 2) * 4 + 3], 255);
  assert.equal(data[(1 * width + 1) * 4 + 3], 255);
  assert.equal(hasTransparentEdge(data, width, width), true);
});

test("バナーの弾の選び方: タイトルごとに分け、ワンピースを先に。弾は種類（OP→EB→ST→そのほか）ごとに番号の新しい順", () => {
  let order = 0;
  const row = (title_key: string, set_code: string | null, set_name: string, source_type = title_key) => ({
    id: `${title_key}-${set_code ?? set_name}-${source_type}`, set_name, set_code, card_count: 10, source_type, title_key,
    title_name: title_key === "onepiece" ? "ワンピースカード" : "デジモンカードゲーム",
    created_at: `2026-12-${String(27 - order++).padStart(2, "0")}T00:00:00Z`, // 並べた順に古くなる（いちばん上が新しい取込）
  });
  const groups = groupBannerBatches([
    row("digimon", "BT-21", "デジモン新弾"),
    row("onepiece", "ST-37", "砂漠の王女と海賊たち"),
    row("onepiece", "OP-09", "四皇"),
    row("onepiece", "OP-18", "神の支配【OP-18】"),
    row("onepiece", null, "プロモーション"),
    row("onepiece", "PRB-02", "プレミアムブースター"),
    row("onepiece", "EB-06", "EAST BLUE"),
    row("onepiece", "OP-18", "神の支配", "manual:onepiece"),
    row("onepiece", "OP-10", "王族の血統"),
    row("digimon", "EX-09", "デジモンエクストラ"),
    row("digimon", "BT-20", "デジモン前の弾"),
  ]);
  assert.deepEqual(groups.map((group) => `${group.name}:${group.batches.length}`), ["ワンピースカード:8", "デジモンカードゲーム:3"]);
  assert.deepEqual(groups[0].batches.map((batch) => batch.label), [
    "OP-18 神の支配",
    "OP-18 神の支配（手入力）",
    "OP-10 王族の血統",
    "OP-09 四皇",
    "EB-06 EAST BLUE",
    "ST-37 砂漠の王女と海賊たち",
    "PRB-02 プレミアムブースター",
    "プロモーション",
  ]);
  assert.deepEqual(groups[1].batches.map((batch) => batch.label), ["BT-21 デジモン新弾", "BT-20 デジモン前の弾", "EX-09 デジモンエクストラ"]);
});

test("弾の一覧のパス: OP18・op-18・ST-37 を Shopify の handle（op-18・st-37）にそろえる。形が違えば空", async () => {
  const { setCollectionPath } = await import("../lib/banner");
  assert.equal(setCollectionPath("OP18"), "/collections/op-18");
  assert.equal(setCollectionPath("op-18"), "/collections/op-18");
  assert.equal(setCollectionPath(" ST-37 "), "/collections/st-37");
  assert.equal(setCollectionPath("EB4"), "/collections/eb-04");
  assert.equal(setCollectionPath("PRB-01"), "/collections/prb-01");
  assert.equal(setCollectionPath(""), "");
  assert.equal(setCollectionPath("手入力"), "");
});
