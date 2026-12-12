import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { loginIdSchema, nameSchema, passwordSchema } from "@/lib/auth-rules";
import { query } from "@/lib/db";
import { hashPassword } from "@/lib/password";

const schema = z.object({ loginId: loginIdSchema, name: nameSchema, password: passwordSchema, isAdmin: z.boolean() });

export async function POST(request: Request) {
  const admin = await requireAdmin();
  if ("response" in admin) return admin.response;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
  const { loginId, name, password, isAdmin } = parsed.data;
  const result = await query(
    "INSERT INTO users(login_id,name,password_hash,is_admin) VALUES($1,$2,$3,$4) ON CONFLICT(login_id) DO NOTHING",
    [loginId, name, await hashPassword(password), isAdmin],
  );
  if (!result.rowCount) return NextResponse.json({ error: "そのログインIDはもう使われています" }, { status: 409 });
  return NextResponse.json({ ok: true });
}
