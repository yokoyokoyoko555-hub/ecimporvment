import { NextResponse } from "next/server";
import { BANNER_PATTERNS, type BannerPattern } from "@/lib/banner";
import { BannerAiError, MAX_AI_INPUT_BYTES, MAX_AI_NOTE, generateBannerArt } from "@/lib/banner-ai";

export const maxDuration = 200;

// バナーの画面: 入れた絵（キービジュアル）から、AI（Gemini）でバナーの絵を作る。文字はのせない（画面の型が重ねる）
export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  const file = form?.get("art");
  if (!(file instanceof File) || !file.size) return NextResponse.json({ error: "もとにする絵を選んでください" }, { status: 400 });
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return NextResponse.json({ error: "PNG・JPG・WebP の絵を選んでください" }, { status: 400 });
  if (file.size > MAX_AI_INPUT_BYTES) return NextResponse.json({ error: "絵が大きすぎます（10MB まで）" }, { status: 413 });
  const patternValue = String(form?.get("pattern") || "booster");
  const pattern = (patternValue in BANNER_PATTERNS ? patternValue : "booster") as BannerPattern;
  const note = String(form?.get("note") || "").slice(0, MAX_AI_NOTE);
  try {
    const art = await generateBannerArt({ bytes: new Uint8Array(await file.arrayBuffer()), mimeType: file.type, pattern, note });
    return new NextResponse(Buffer.from(art.base64, "base64"), {
      headers: { "Content-Type": art.mimeType, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Banner-Model": art.model },
    });
  } catch (error) {
    if (error instanceof BannerAiError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ error: "絵を作れませんでした" }, { status: 500 });
  }
}
