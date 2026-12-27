import test from "node:test";
import assert from "node:assert/strict";
import { groupCollections } from "../lib/collection-groups";

test("一覧の並び: 特集 → OP → EB・PRB → ST → そのほか。弾は新しい順で、名前の先頭に弾のコード", () => {
  const groups = groupCollections([
    { handle: "uc", title: "UC", count: 541 },
    { handle: "st-01", title: "Straw Hat Crew ST-01", count: 17 },
    { handle: "op-08", title: "Two Legends OP-08", count: 183 },
    { handle: "sale", title: "★Special Price★", count: 1200 },
    { handle: "st-37", title: "Red/Blue Monkey.D.Luffy ST-37", count: 54 },
    { handle: "op-18", title: "The Dominance of God OP-18", count: 240 },
    { handle: "prb-02", title: "Premium Booster PRB-02", count: 90 },
    { handle: "eb-03", title: "Heroines EB-03", count: 80 },
    { handle: "new-arrivals", title: "New Arrivals", count: 54 },
    { handle: "starter-deck", title: "Starter Deck (All Items)", count: 693 },
  ]);
  assert.deepEqual(groups.map((group) => [group.label, group.items.map((item) => item.handle)]), [
    ["特集", ["sale", "new-arrivals"]],
    ["ブースター（OP）", ["op-18", "op-08"]],
    ["エクストラ・プレミアム（EB・PRB）", ["eb-03", "prb-02"]],
    ["スタートデッキ（ST）", ["st-37", "st-01"]],
    ["種類・レアなど", ["starter-deck", "uc"]],
  ]);
  assert.equal(groups[1].items[0].label, "OP-18 The Dominance of God（240件）");
  assert.equal(groups[3].items[0].label, "ST-37 Red/Blue Monkey.D.Luffy（54件）");
  assert.equal(groups[0].items[0].label, "★Special Price★（1200件）");
});
