import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { PsaError } from "@/lib/psa";
import { fetchMaskedPsaImages } from "@/lib/psa-lookup";
import { fail } from "@/lib/special-products-db";
import { publicOrigin } from "@/lib/public-origin";

// PSA の写真を取り、鑑定番号・バーコード・QR をぼかして保存し、公開の URL を返す（admin の窓口と同じ lib/psa-lookup.ts）
export async function POST(request: Request, context: { params: Promise<{ cert: string }> }) {
  const token = process.env.PSA_API_TOKEN?.trim();
  if (!token) return fail("PSAの鍵（PSA_API_TOKEN）が設定されていません", 503);
  const { cert } = await context.params;
  if (!/^\d{5,12}$/.test(cert)) return fail("PSAの鑑定番号を数字で入力してください", 400);
  try {
    const urls = await fetchMaskedPsaImages(cert, token, publicOrigin(request), {
      saveImage: async ({ id, cert: number, side, data }) => {
        await query(
          `INSERT INTO psa_images (id, cert_number, side, data) VALUES ($1,$2,$3,$4)
           ON CONFLICT (cert_number, side) DO UPDATE SET id=EXCLUDED.id, data=EXCLUDED.data, created_at=now()`,
          [id, number, side, data],
        );
      },
    });
    return NextResponse.json({ urls });
  } catch (error) {
    if (error instanceof PsaError) return fail(error.message, error.status);
    console.error(error);
    return fail("PSAの写真を取り込めませんでした", 500);
  }
}
