import { test } from "node:test";
import assert from "node:assert/strict";
import { nextParallelCode, productCountOf, titleKeyOfSourceType } from "../lib/manual-cards";

test("手で足すパラレルは、同じ型番で使っていない番号にする（傷ありの D は同じ番号として数える）", () => {
  assert.equal(nextParallelCode([]), "P1");
  assert.equal(nextParallelCode(["N", "P1"]), "P2");
  assert.equal(nextParallelCode(["N", "ND", "P1", "P1D", "P3"]), "P2");
  assert.equal(nextParallelCode(["N", "P"]), "P1");
});

test("取込の種類からタイトルを出し、傷ありも数に入れる", () => {
  assert.equal(titleKeyOfSourceType("onepiece"), "onepiece");
  assert.equal(titleKeyOfSourceType("manual:digimon"), "digimon");
  const card = { cardName: "a", cardNumber: "ST37-001", colors: [], isParallel: true, createDamaged: true, initialStock: null, exportEnabled: true };
  assert.equal(productCountOf([card, { ...card, createDamaged: false }]), 3);
});

test("ワンピースのパラレルのレアリティは、取込と同じ書き方にする", async () => {
  const { onePieceParallelRarity } = await import("../lib/manual-cards");
  assert.equal(onePieceParallelRarity("L"), "リーダーパラレル");
  assert.equal(onePieceParallelRarity("SR"), "パラレル");
  assert.equal(onePieceParallelRarity(""), "パラレル");
  assert.equal(onePieceParallelRarity("スーパーパラレル"), "スーパーパラレル");
  assert.equal(onePieceParallelRarity("SP"), "SP");
});
