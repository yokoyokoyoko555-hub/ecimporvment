import { NextResponse } from "next/server";
import { lookupPsaCert, PsaError } from "@/lib/psa";
import { fail } from "@/lib/special-products-db";

export async function GET(_request: Request, context: { params: Promise<{ cert: string }> }) {
  const token = process.env.PSA_API_TOKEN?.trim();
  if (!token) return fail("PSAの鍵（PSA_API_TOKEN）が設定されていません", 503);
  const { cert } = await context.params;
  if (!/^\d{5,12}$/.test(cert)) return fail("PSAの鑑定番号を数字で入力してください", 400);
  try {
    return NextResponse.json(await lookupPsaCert(cert, token));
  } catch (error) {
    if (error instanceof PsaError) return fail(error.message, error.status);
    console.error(error);
    return fail("PSAで調べられませんでした", 500);
  }
}
