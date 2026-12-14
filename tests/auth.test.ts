import test from "node:test";
import assert from "node:assert/strict";
import { isPublicPath, loginIdSchema, safeNextPath } from "../lib/auth-rules";
import { hashPassword, sameSecret, verifyPassword } from "../lib/password";

test("パスワードは元に戻せない形で保存し、正しいときだけ通す", async () => {
  const stored = await hashPassword("correct horse");
  assert.ok(!stored.includes("correct"));
  assert.notEqual(stored, await hashPassword("correct horse"));
  assert.equal(await verifyPassword("correct horse", stored), true);
  assert.equal(await verifyPassword("correct horsf", stored), false);
  assert.equal(await verifyPassword("", "broken"), false);
  assert.equal(sameSecret("a", "a"), true);
  assert.equal(sameSecret("a", "ab"), false);
});

test("ログイン後は、このサイトの中にしか移動しない", () => {
  assert.equal(safeNextPath("/products?page=2"), "/products?page=2");
  for (const path of [null, "", "https://example.com", "//example.com", "/\\example.com", "/\t/example.com", "javascript:alert(1)", "/login?next=/", "/api/exports"])
    assert.equal(safeNextPath(path), "/", String(path));
});

test("ログインなしで開けるのは決めたものだけ", () => {
  assert.ok(["/login", "/api/health", "/api/auth/login", "/api/auth/setup"].every(isPublicPath));
  assert.ok(isPublicPath(`/api/psa-images/${"a".repeat(32)}.jpg`));
  assert.ok(!["/api/psa-images/1.jpg", `/api/psa-images/${"a".repeat(32)}.png`].some(isPublicPath));
  assert.ok(!["/", "/products", "/api/exports", "/api/auth/password", "/api/accounts", "/api/health/x", "/login/x"].some(isPublicPath));
});

test("ログインIDは小文字にそろえる", () => {
  assert.equal(loginIdSchema.parse(" Yamada.T "), "yamada.t");
  assert.equal(loginIdSchema.safeParse("山田").success, false);
});
