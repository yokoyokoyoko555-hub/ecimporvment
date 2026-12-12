import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { AccountManager, PasswordForm, type Account } from "./account-forms";
import "./accounts.css";

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await currentUser();
  if (!user) redirect("/login");
  const accounts = user.is_admin
    ? (await query<Account>(
        `SELECT id,login_id,name,is_admin,active,to_char(last_login_at AT TIME ZONE 'Asia/Tokyo','YYYY/MM/DD HH24:MI') AS last_login
         FROM users ORDER BY active DESC,created_at`,
      )).rows
    : [];
  return (
    <>
      <header className="topline">
        <div>
          <div className="eyebrow">Accounts</div>
          <h1>アカウント</h1>
          <p className="subtitle">{user.name}（{user.login_id}）でログインしています。</p>
        </div>
      </header>
      <div className="accounts">
        {user.is_admin && <AccountManager accounts={accounts} currentId={user.id} />}
        <PasswordForm />
      </div>
    </>
  );
}
