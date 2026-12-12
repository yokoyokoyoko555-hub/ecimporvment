"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { PASSWORD_MIN } from "@/lib/auth-rules";
import { sendJson } from "@/lib/post-json";

export type Account = { id: string; login_id: string; name: string; is_admin: boolean; active: boolean; last_login: string | null };
type Message = { error: boolean; text: string } | null;

function useSender() {
  const router = useRouter();
  const [message, setMessage] = useState<Message>(null);
  const [sending, setSending] = useState(false);
  async function send(url: string, body: unknown, done: string, method?: string) {
    if (sending) return false;
    setSending(true);
    setMessage(null);
    try {
      await sendJson(url, body, method);
      setMessage({ error: false, text: done });
      router.refresh();
      return true;
    } catch (error) {
      setMessage({ error: true, text: error instanceof Error ? error.message : "処理に失敗しました" });
      return false;
    } finally {
      setSending(false);
    }
  }
  return { message, sending, send };
}

const MessageLine = ({ message }: { message: Message }) =>
  message && <p role="status" className={message.error ? "formError" : "notice"}>{message.text}</p>;

export function AccountManager({ accounts, currentId }: { accounts: Account[]; currentId: string }) {
  const { message, sending, send } = useSender();

  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    const created = await send(
      "/api/accounts",
      { loginId: values.loginId, name: values.name, password: values.password, isAdmin: values.role === "admin" },
      `${values.name} さんのアカウントを作りました。ログインIDとパスワードを本人に伝えてください。`,
    );
    if (created) form.reset();
  }

  const change = (account: Account, body: object, done: string) =>
    send(`/api/accounts/${account.id}`, body, done, "PATCH");

  function resetPassword(account: Account) {
    const password = prompt(`${account.name} さんの新しいパスワード（${PASSWORD_MIN}文字以上）`);
    if (password) void change(account, { password }, `${account.name} さんのパスワードを変えました。本人に伝えてください。`);
  }

  function toggleActive(account: Account) {
    if (account.active && !confirm(`${account.name} さんのアカウントを停止しますか？すぐにログアウトされます。`)) return;
    void change(account, { active: !account.active }, `${account.name} さんのアカウントを${account.active ? "停止" : "再開"}しました。`);
  }

  return (
    <section className="panel">
      <div className="panelHeader"><h2>アカウント一覧</h2></div>
      <div className="accountTable">
        <table className="table">
          <thead><tr><th>名前</th><th>ログインID</th><th>権限</th><th>最後のログイン</th><th>操作</th></tr></thead>
          <tbody>
            {accounts.map((account) => (
              <tr key={account.id} className={account.active ? undefined : "stopped"}>
                <td>{account.name}{!account.active && <> <span className="badge">停止中</span></>}</td>
                <td>{account.login_id}</td>
                <td>{account.is_admin ? "管理者" : "スタッフ"}</td>
                <td>{account.last_login || "まだなし"}</td>
                <td>
                  {account.id === currentId ? "自分" : (
                    <div className="accountActions">
                      <button type="button" className="button secondary" disabled={sending} onClick={() => resetPassword(account)}>パスワード再設定</button>
                      <button type="button" className="button secondary" disabled={sending} onClick={() => void change(account, { isAdmin: !account.is_admin }, `${account.name} さんを${account.is_admin ? "スタッフ" : "管理者"}にしました。`)}>
                        {account.is_admin ? "スタッフにする" : "管理者にする"}
                      </button>
                      <button type="button" className="button secondary" disabled={sending} onClick={() => toggleActive(account)}>{account.active ? "停止" : "再開"}</button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form className="accountForm" method="post" onSubmit={create}>
        <h3>アカウントを追加</h3>
        <div className="accountFields">
          <div className="field"><label htmlFor="name">名前</label><input id="name" name="name" maxLength={50} autoComplete="off" required /></div>
          <div className="field"><label htmlFor="loginId">ログインID（半角英数字、3文字以上）</label><input id="loginId" name="loginId" maxLength={50} autoComplete="off" autoCapitalize="none" spellCheck={false} required /></div>
          <div className="field"><label htmlFor="password">最初のパスワード（{PASSWORD_MIN}文字以上）</label><input id="password" name="password" type="text" minLength={PASSWORD_MIN} maxLength={128} autoComplete="off" required /></div>
          <div className="field"><label htmlFor="role">権限</label><select id="role" name="role" defaultValue="staff"><option value="staff">スタッフ（全機能。アカウント管理は不可）</option><option value="admin">管理者</option></select></div>
        </div>
        <button className="button" disabled={sending}>追加</button>
        <MessageLine message={message} />
      </form>
    </section>
  );
}

export function PasswordForm() {
  const { message, sending, send } = useSender();
  const [mismatch, setMismatch] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    setMismatch(values.next !== values.confirm);
    if (values.next !== values.confirm) return;
    if (await send("/api/auth/password", { current: values.current, next: values.next }, "パスワードを変えました。ほかの端末はログアウトされます。")) form.reset();
  }

  return (
    <section className="panel">
      <div className="panelHeader"><h2>自分のパスワードを変える</h2></div>
      <form className="accountForm" method="post" onSubmit={submit}>
        <div className="accountFields">
          <div className="field"><label htmlFor="current">今のパスワード</label><input id="current" name="current" type="password" autoComplete="current-password" maxLength={128} required /></div>
          <div className="field"><label htmlFor="next">新しいパスワード（{PASSWORD_MIN}文字以上）</label><input id="next" name="next" type="password" autoComplete="new-password" minLength={PASSWORD_MIN} maxLength={128} required /></div>
          <div className="field"><label htmlFor="confirm">新しいパスワード（もう一度）</label><input id="confirm" name="confirm" type="password" autoComplete="new-password" maxLength={128} required /></div>
        </div>
        <button className="button" disabled={sending}>変更</button>
        <MessageLine message={mismatch ? { error: true, text: "2つのパスワードが違います" } : message} />
      </form>
    </section>
  );
}
