"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function DeleteImportButton({
  batchId,
  setName,
  status,
  redirectTo,
}: {
  batchId: string;
  setName: string;
  status: string;
  redirectTo?: string;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function remove() {
    const text = status === "failed"
      ? `失敗した取込「${setName}」を削除しますか？`
      : `取込「${setName}」を、カードと商品ごと削除しますか？\n元に戻せません。おちゃのこ・スマレジにもう入れた商品は消えません（CardFlow の中だけ消えます）。`;
    if (loading || !window.confirm(text)) return;
    setLoading(true);
    try {
      const response = await fetch(`/api/imports/${batchId}`, { method: "DELETE" });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "削除に失敗しました");
      if (redirectTo) router.push(redirectTo);
      router.refresh();
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "削除に失敗しました");
      setLoading(false);
    }
  }

  return (
    <button className="button secondary" type="button" disabled={loading} onClick={remove}>
      {loading ? "削除中…" : "削除"}
    </button>
  );
}
