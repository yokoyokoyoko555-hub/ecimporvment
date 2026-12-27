import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { pool, query } from "./db";
import { hashPassword, sha256, verifyPassword } from "./password";

export const SESSION_COOKIE = "cardflow_session";
const SESSION_DAYS = 30;
const MAX_FAILURES = 10;

export type SessionUser = { id: string; login_id: string; name: string; is_admin: boolean };

export async function findSessionUser(token: string | undefined) {
  if (!token || !pool) return null;
  const result = await query<SessionUser>(
    `SELECT u.id,u.login_id,u.name,u.is_admin FROM user_sessions s JOIN users u ON u.id=s.user_id
     WHERE s.token_hash=$1 AND s.expires_at>now() AND u.active`,
    [sha256(token)],
  );
  return result.rows[0] || null;
}

export async function currentUser() {
  return findSessionUser((await cookies()).get(SESSION_COOKIE)?.value);
}

/** middleware を通らない窓口（lib/auth-rules.ts の UPLOAD_PATHS）で使う。ログインしていなければ、返すべき応答を返す */
export async function requireUser(): Promise<{ user: SessionUser } | { response: NextResponse }> {
  const user = await currentUser();
  if (!user)
    return { response: NextResponse.json({ error: "ログインの期限が切れています。ページを読み込み直して、ログインしてください" }, { status: 401 }) };
  return { user };
}

/** 管理者だけの処理で使う。管理者でなければ、返すべき応答を返す */
export async function requireAdmin(): Promise<{ user: SessionUser } | { response: NextResponse }> {
  const user = await currentUser();
  if (!user) return { response: NextResponse.json({ error: "ログインしてください" }, { status: 401 }) };
  if (!user.is_admin) return { response: NextResponse.json({ error: "管理者だけが使えます" }, { status: 403 }) };
  return { user };
}

export async function hasUsers() {
  const result = await query<{ exists: boolean }>("SELECT EXISTS(SELECT 1 FROM users) AS exists");
  return result.rows[0].exists;
}

export async function startSession(userId: string) {
  const token = randomBytes(32).toString("base64url");
  await query("DELETE FROM user_sessions WHERE expires_at<now()");
  await query(
    "INSERT INTO user_sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+make_interval(days=>$3))",
    [sha256(token), userId, SESSION_DAYS],
  );
  await query("UPDATE users SET last_login_at=now() WHERE id=$1", [userId]);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
}

export async function endSession() {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) await query("DELETE FROM user_sessions WHERE token_hash=$1", [sha256(token)]);
  store.delete(SESSION_COOKIE);
}

export async function isBlocked(loginId: string) {
  const result = await query<{ count: number }>(
    "SELECT count(*)::int AS count FROM login_failures WHERE login_id=$1 AND created_at>now()-interval '15 minutes'",
    [loginId],
  );
  return result.rows[0].count >= MAX_FAILURES;
}

export async function recordFailure(loginId: string) {
  await query("DELETE FROM login_failures WHERE created_at<now()-interval '1 day'");
  await query("INSERT INTO login_failures(login_id) VALUES($1)", [loginId]);
}

export const clearFailures = (loginId: string) =>
  query("DELETE FROM login_failures WHERE login_id=$1", [loginId]);

// 存在しないIDでも同じだけ時間をかけ、IDがあるかどうかを悟られないようにする
let dummyHash: Promise<string> | undefined;

export async function checkPassword(loginId: string, password: string) {
  const result = await query<{ id: string; password_hash: string; active: boolean }>(
    "SELECT id,password_hash,active FROM users WHERE login_id=$1",
    [loginId],
  );
  const user = result.rows[0];
  dummyHash ??= hashPassword("not-a-real-password");
  const matched = await verifyPassword(password, user?.password_hash ?? (await dummyHash));
  return user && matched && user.active ? user.id : null;
}
