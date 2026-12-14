import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { lookupPsaImages, PsaError } from "@/lib/psa";
import { maskPsaImage } from "@/lib/psa-image";
import { fail } from "@/lib/special-products-db";

// PSA の写真を取り、鑑定番号・バーコード・QR をぼかして保存し、公開の URL を返す
export async function POST(request: Request, context: { params: Promise<{ cert: string }> }) {
  const token = process.env.PSA_API_TOKEN?.trim();
  if (!token) return fail("PSAの鍵（PSA_API_TOKEN）が設定されていません", 503);
  const { cert } = await context.params;
  if (!/^\d{5,12}$/.test(cert)) return fail("PSAの鑑定番号を数字で入力してください", 400);
  try {
    const found = await lookupPsaImages(cert, token);
    const sides = (["front", "back"] as const).filter((side) => found[side]);
    if (!sides.length) return fail("PSAにこのカードの写真がありません。写真は自分で撮って入れてください", 404);
    const origin = publicOrigin(request);
    const urls: string[] = [];
    for (const side of sides) {
      const response = await fetch(found[side]!, { cache: "no-store", signal: AbortSignal.timeout(20_000) });
      if (!response.ok) throw new PsaError(`PSAの写真を取れませんでした（${response.status}）`, 502);
      const masked = await maskPsaImage(Buffer.from(await response.arrayBuffer()), side);
      // 取り直すたびに URL を変える（Shopify や画面に前の写真が残らないように）
      const id = randomBytes(16).toString("hex");
      await query(
        `INSERT INTO psa_images (id, cert_number, side, data) VALUES ($1,$2,$3,$4)
         ON CONFLICT (cert_number, side) DO UPDATE SET id=EXCLUDED.id, data=EXCLUDED.data, created_at=now()`,
        [id, cert, side, masked],
      );
      urls.push(`${origin}/api/psa-images/${id}.jpg`);
    }
    return NextResponse.json({ urls });
  } catch (error) {
    if (error instanceof PsaError) return fail(error.message, error.status);
    console.error(error);
    return fail("PSAの写真を取り込めませんでした", 500);
  }
}

/** Railway の前の仕組みを通ってくるので、お客さんから見えるアドレスは x-forwarded-* で見る */
function publicOrigin(request: Request) {
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host;
  const proto = request.headers.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto.split(",")[0]}://${host.split(",")[0]}`;
}
