import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { passwordSchema } from "@/lib/auth-rules";
import { pool } from "@/lib/db";
import { hashPassword } from "@/lib/password";

const schema = z
  .object({ active: z.boolean(), isAdmin: z.boolean(), password: passwordSchema })
  .partial()
  .refine((change) => Object.keys(change).length > 0, "変更する内容がありません");

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin();
  if ("response" in admin) return admin.response;
  const id = z.uuid().safeParse((await params).id);
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!id.success) return NextResponse.json({ error: "アカウントが見つかりません" }, { status: 404 });
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
  const { active, isAdmin, password } = parsed.data;
  if (id.data === admin.user.id)
    return NextResponse.json({ error: "自分のアカウントはここでは変えられません。パスワードは「自分のパスワードを変える」から変えてください" }, { status: 400 });
  const passwordHash = password === undefined ? null : await hashPassword(password);

  const client = await pool!.connect();
  try {
    await client.query("BEGIN");
    // 2人の管理者が同時に互いを外して、管理者がいなくなるのを防ぐ
    const admins = await client.query<{ id: string }>("SELECT id FROM users WHERE is_admin AND active ORDER BY id FOR UPDATE");
    if (!admins.rows.some((row) => row.id === admin.user.id)) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "管理者だけが使えます" }, { status: 403 });
    }
    const result = await client.query<{ login_id: string }>(
      `UPDATE users SET active=COALESCE($2,active),is_admin=COALESCE($3,is_admin),
         password_hash=COALESCE($4,password_hash),updated_at=now() WHERE id=$1 RETURNING login_id`,
      [id.data, active ?? null, isAdmin ?? null, passwordHash],
    );
    if (!result.rowCount) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "アカウントが見つかりません" }, { status: 404 });
    }
    if (active === false || passwordHash) await client.query("DELETE FROM user_sessions WHERE user_id=$1", [id.data]);
    if (passwordHash) await client.query("DELETE FROM login_failures WHERE login_id=$1", [result.rows[0].login_id]);
    await client.query("COMMIT");
    return NextResponse.json({ ok: true });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error(error);
    return NextResponse.json({ error: "変更できませんでした" }, { status: 500 });
  } finally {
    client.release();
  }
}
