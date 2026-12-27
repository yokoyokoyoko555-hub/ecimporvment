import { requireUser } from "@/lib/auth";
import { NextResponse } from "next/server";
import { BANNER_PATTERNS, type BannerPattern } from "@/lib/banner";
import { AI_IMAGE_ROLES, BannerAiError, MAX_AI_INPUT_BYTES, MAX_AI_NOTE, generateBannerArt, type AiImageRole } from "@/lib/banner-ai";

export const maxDuration = 200;

// バナーの画面: キービジュアル・弾の公式ロゴ・パッケージ・店のロゴ（ロゴとパッケージは画面で背景を抜いたもの）から、
// AI（Gemini）でバナー全体を作る。発売日の札だけは画面が文字で重ねる
const FIELDS: Record<AiImageRole, string> = { keyVisual: "art", titleLogo: "title_logo", package: "package", shopLogo: "shop_logo" };

export async function POST(request: Request) {
  const auth = await requireUser(); // middleware を通らない窓口（lib/auth-rules.ts の UPLOAD_PATHS）
  if ("response" in auth) return auth.response;
  // 思いがけないエラーでも、理由のわかる JSON を返す（前は Next の素の 500 になり、画面に理由が出なかった）
  try {
    return await generate(request);
  } catch (error) {
    console.error("バナーの AI で思いがけないエラー", error);
    const name = error instanceof Error ? error.name : "Error";
    return NextResponse.json({ error: `絵を作れませんでした（CardFlow の中のエラー: ${name}）。もう一度押しても続くときは知らせてください` }, { status: 500 });
  }
}

async function generate(request: Request) {
  const form = await request.formData().catch(() => null);
  const images: { role: AiImageRole; bytes: Uint8Array; mimeType: string }[] = [];
  for (const role of AI_IMAGE_ROLES) {
    const file = form?.get(FIELDS[role]);
    if (!(file instanceof File) || !file.size) {
      if (role === "keyVisual") return NextResponse.json({ error: "キービジュアルを選んでください" }, { status: 400 });
      continue;
    }
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return NextResponse.json({ error: "PNG・JPG・WebP の画像を選んでください" }, { status: 400 });
    if (file.size > MAX_AI_INPUT_BYTES) return NextResponse.json({ error: "画像が大きすぎます（10MB まで）" }, { status: 413 });
    images.push({ role, bytes: new Uint8Array(await file.arrayBuffer()), mimeType: file.type });
  }
  const patternValue = String(form?.get("pattern") || "booster");
  const pattern = (patternValue in BANNER_PATTERNS ? patternValue : "booster") as BannerPattern;
  const note = String(form?.get("note") || "").slice(0, MAX_AI_NOTE);
  const heading = String(form?.get("heading") || "");
  const code = String(form?.get("code") || "");
  try {
    const art = await generateBannerArt({ images, pattern, heading, code, note });
    return new NextResponse(Buffer.from(art.base64, "base64"), {
      headers: { "Content-Type": art.mimeType, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Banner-Model": art.model },
    });
  } catch (error) {
    if (error instanceof BannerAiError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error(error);
    return NextResponse.json({ error: "絵を作れませんでした" }, { status: 500 });
  }
}
