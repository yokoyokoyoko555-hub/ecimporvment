"use client";

import { useState } from "react";
import { PASSWORD_MIN } from "@/lib/auth-rules";
import { sendJson } from "@/lib/post-json";

export function LoginForm({ setup, nextPath }: { setup: boolean; nextPath: string }) {
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    const values = Object.fromEntries(new FormData(event.currentTarget));
    if (setup && values.password !== values.confirm) return setError("2つのパスワードが違います");
    setSending(true);
    setError("");
    try {
      await sendJson(setup ? "/api/auth/setup" : "/api/auth/login", values);
      // サイドバーも含めて読み込み直す
      window.location.assign(nextPath);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "ログインできませんでした");
      setSending(false);
    }
  }

  return (
    <form className="form" method="post" onSubmit={submit}>
      {setup && (
        <>
          <div className="field">
            <label htmlFor="code">初期設定コード（Railway の SETUP_CODE）</label>
            <input id="code" name="code" type="password" autoComplete="off" required />
          </div>
          <div className="field">
            <label htmlFor="name">名前</label>
            <input id="name" name="name" autoComplete="name" maxLength={50} required />
          </div>
        </>
      )}
      <div className="field">
        <label htmlFor="loginId">ログインID{setup && "（半角英数字、3文字以上）"}</label>
        <input id="loginId" name="loginId" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={50} required autoFocus={!setup} />
      </div>
      <div className="field">
        <label htmlFor="password">パスワード{setup && `（${PASSWORD_MIN}文字以上）`}</label>
        <input id="password" name="password" type="password" autoComplete={setup ? "new-password" : "current-password"} minLength={setup ? PASSWORD_MIN : undefined} maxLength={128} required />
      </div>
      {setup && (
        <div className="field">
          <label htmlFor="confirm">パスワード（もう一度）</label>
          <input id="confirm" name="confirm" type="password" autoComplete="new-password" maxLength={128} required />
        </div>
      )}
      {error && <p className="formError" role="alert">{error}</p>}
      <button className="button" disabled={sending}>{sending ? "確認しています…" : setup ? "管理者を作る" : "ログイン"}</button>
    </form>
  );
}
