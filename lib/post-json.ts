/** JSONを送り、失敗したときは画面に出せる日本語のエラーを投げる */
export async function sendJson(url: string, body: unknown = {}, method = "POST") {
  const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (response.ok) return;
  const result = await response.json().catch(() => null);
  throw new Error(result?.error || "処理に失敗しました。時間をおいてやり直してください");
}
