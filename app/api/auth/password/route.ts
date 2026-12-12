import { NextResponse } from "next/server";
import { z } from "zod";
import { checkPassword, clearFailures, currentUser, isBlocked, recordFailure, startSession } from "@/lib/auth";
import { passwordSchema } from "@/lib/auth-rules";
import { query } from "@/lib/db";
import { hashPassword } from "@/lib/password";

const schema = z.object({ current: z.string().min(1, "今のパスワードを入力してください").max(128), next: passwordSchema });

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "ログインしてください" }, { status: 401 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
  if (await isBlocked(user.login_id))
    return NextResponse.json({ error: "続けて失敗したため、一時的に止めています。15分ほど待ってからやり直してください" }, { status: 429 });
  if (!(await checkPassword(user.login_id, parsed.data.current))) {
    await recordFailure(user.login_id);
    return NextResponse.json({ error: "今のパスワードが違います" }, { status: 400 });
  }
  await clearFailures(user.login_id);
  await query("UPDATE users SET password_hash=$2,updated_at=now() WHERE id=$1", [user.id, await hashPassword(parsed.data.next)]);
  // ほかの端末をログアウトさせ、この端末だけ入り直す
  await query("DELETE FROM user_sessions WHERE user_id=$1", [user.id]);
  await startSession(user.id);
  return NextResponse.json({ ok: true });
}
