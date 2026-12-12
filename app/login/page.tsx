import { redirect } from "next/navigation";
import { currentUser, hasUsers } from "@/lib/auth";
import { safeNextPath } from "@/lib/auth-rules";
import { hasDatabase } from "@/lib/db";
import { LoginForm } from "./login-form";
import "./login.css";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await searchParams;
  const nextPath = safeNextPath(typeof next === "string" ? next : null);
  if (await currentUser()) redirect(nextPath);
  const setup = hasDatabase && !(await hasUsers());
  return (
    <div className="login">
      <div className="card">
        <div className="brand"><span className="brandMark">CF</span><div>CardFlow<small>商品登録支援</small></div></div>
        <h1>{setup ? "最初の管理者を作る" : "ログイン"}</h1>
        {!hasDatabase ? (
          <p>データベースが接続されていないため、ログインできません。</p>
        ) : setup && !process.env.SETUP_CODE ? (
          <p>Railway の変数 SETUP_CODE に初期設定コードを入れてから、このページを読み込み直してください。</p>
        ) : (
          <LoginForm setup={setup} nextPath={nextPath} />
        )}
      </div>
    </div>
  );
}
