import { query } from "@/lib/db";

// ぼかしたあとの PSA の写真。Shopify が取りにくるので、ログインなしで開ける（lib/auth-rules.ts）。
// URL は推測できない文字列で、鑑定番号は入れない
export async function GET(_request: Request, context: { params: Promise<{ file: string }> }) {
  const { file } = await context.params;
  const id = file.match(/^([0-9a-f]{32})\.jpg$/)?.[1];
  if (!id) return new Response("Not found", { status: 404 });
  const result = await query<{ data: Buffer }>("SELECT data FROM psa_images WHERE id=$1", [id]);
  const row = result.rows[0];
  if (!row) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(row.data), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=31536000, immutable" },
  });
}
