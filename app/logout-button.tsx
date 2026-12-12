"use client";

import { sendJson } from "@/lib/post-json";

export function LogoutButton() {
  return (
    <button
      type="button"
      onClick={() => {
        // 期限切れなどで失敗しても、ログイン画面へ進めばよい
        void sendJson("/api/auth/logout").catch(() => undefined).then(() => window.location.assign("/login"));
      }}
    >
      ログアウト
    </button>
  );
}
