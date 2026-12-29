import assert from "node:assert/strict";
import test from "node:test";
import { moveTo } from "../lib/slide-order";

test("スライドの並べ替え: 前へも後ろへも、置いた場所に入り、ほかの順番は変わらない", () => {
  const ids = ["a", "b", "c", "d"];
  assert.deepEqual(moveTo(ids, "d", 0), ["d", "a", "b", "c"]);
  assert.deepEqual(moveTo(ids, "a", 2), ["b", "c", "a", "d"]);
  assert.deepEqual(moveTo(ids, "a", 3), ["b", "c", "d", "a"]);
  assert.deepEqual(ids, ["a", "b", "c", "d"]);
});

test("スライドの並べ替え: 同じ場所・範囲の外・ない id は、元のまま", () => {
  const ids = ["a", "b"];
  for (const [id, to] of [["a", 0], ["a", -1], ["b", 2], ["x", 0]] as const) assert.equal(moveTo(ids, id, to), ids);
});
