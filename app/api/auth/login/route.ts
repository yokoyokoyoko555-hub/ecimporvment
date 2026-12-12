import { NextResponse } from "next/server";
import { z } from "zod";
import { checkPassword, clearFailures, isBlocked, recordFailure, startSession } from "@/lib/auth";

const schema = z.object({ loginId: z.string().trim().toLowerCase().min(1).max(50), password: z.string().min(1).max(128) });

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "ログインIDとパスワードを入力してください" }, { status: 400 });
  const { loginId, password } = parsed.data;
  try {
    if (await isBlocked(loginId))
      return NextResponse.json({ error: "続けて失敗したため、一時的に止めています。15分ほど待ってからやり直してください" }, { status: 429 });
    const userId = await checkPassword(loginId, password);
    if (!userId) {
      await recordFailure(loginId);
      return NextResponse.json({ error: "ログインIDかパスワードが違います" }, { status: 401 });
    }
    await clearFailures(loginId);
    await startSession(userId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "ログインできませんでした。時間をおいてやり直してください" }, { status: 500 });
  }
}
