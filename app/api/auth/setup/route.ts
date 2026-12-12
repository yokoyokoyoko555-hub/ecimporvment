import { NextResponse } from "next/server";
import { z } from "zod";
import { hasUsers, isBlocked, recordFailure, startSession } from "@/lib/auth";
import { loginIdSchema, nameSchema, passwordSchema } from "@/lib/auth-rules";
import { query } from "@/lib/db";
import { hashPassword, sameSecret } from "@/lib/password";

const schema = z.object({ code: z.string().min(1, "初期設定コードを入力してください").max(200), loginId: loginIdSchema, name: nameSchema, password: passwordSchema });
const FAILURE_KEY = "(setup)";

/** 最初の管理者を作る。アカウントが1つもなく、Railway の SETUP_CODE を知っている人だけが使える */
export async function POST(request: Request) {
  const code = process.env.SETUP_CODE;
  if (!code) return NextResponse.json({ error: "SETUP_CODE が設定されていません" }, { status: 503 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
  try {
    if (await hasUsers()) return NextResponse.json({ error: "初期設定は終わっています。ログインしてください" }, { status: 409 });
    if (await isBlocked(FAILURE_KEY))
      return NextResponse.json({ error: "続けて失敗したため、一時的に止めています。15分ほど待ってからやり直してください" }, { status: 429 });
    if (!sameSecret(parsed.data.code, code)) {
      await recordFailure(FAILURE_KEY);
      return NextResponse.json({ error: "初期設定コードが違います" }, { status: 403 });
    }
    const { loginId, name, password } = parsed.data;
    const result = await query<{ id: string }>(
      `INSERT INTO users(login_id,name,password_hash,is_admin) SELECT $1,$2,$3,true
       WHERE NOT EXISTS(SELECT 1 FROM users) RETURNING id`,
      [loginId, name, await hashPassword(password)],
    );
    if (!result.rows[0]) return NextResponse.json({ error: "初期設定は終わっています。ログインしてください" }, { status: 409 });
    await startSession(result.rows[0].id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "アカウントを作れませんでした" }, { status: 500 });
  }
}
