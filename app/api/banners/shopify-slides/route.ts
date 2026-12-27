import { requireUser } from "@/lib/auth";
import { NextResponse } from "next/server";
import { shopifyReady } from "@/lib/shopify-api";
import {
  applySlide, bannerImageName, removeSlide, reorderSlides, toThemeLink, mainThemeId, readHeaderGroup, readSlides, slideThumbnails, suggestTarget, uploadBannerImage, writeHeaderGroup, type Target,
} from "@/lib/shopify-theme-banner";

export const maxDuration = 120;
const MAX_BYTES = 10 * 1024 * 1024;

// バナーの画面: Shopify のトップのスライドを読む（GET）・差し替える／足す（POST）・並べ替える（PUT）・消す（DELETE）
async function current(kind: "set" | "youtube", code: string) {
  const themeId = await mainThemeId();
  const group = await readHeaderGroup(themeId);
  const slides = readSlides(group);
  const thumbs = await slideThumbnails(slides).catch(() => ({} as Record<string, string>));
  return { themeId, group, slides: slides.map((slide) => ({ ...slide, thumb: thumbs[slide.image] ?? "" })), suggested: suggestTarget(slides, kind, code) };
}

const kindOf = (value: unknown) => (value === "youtube" ? "youtube" : "set") as "set" | "youtube";
const fail = (error: unknown) => {
  console.error("Shopify のスライド", error);
  return NextResponse.json({ error: error instanceof Error ? error.message : "Shopify のスライドを扱えませんでした" }, { status: 502 });
};

export async function GET(request: Request) {
  const auth = await requireUser(); // middleware を通らない窓口（lib/auth-rules.ts の UPLOAD_PATHS）
  if ("response" in auth) return auth.response;
  if (!shopifyReady()) return NextResponse.json({ error: "Shopify の鍵が設定されていません" }, { status: 503 });
  const url = new URL(request.url);
  try {
    const { slides, suggested } = await current(kindOf(url.searchParams.get("kind")), url.searchParams.get("code") ?? "");
    return NextResponse.json({ slides, suggested });
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: Request) {
  const auth = await requireUser(); // middleware を通らない窓口（lib/auth-rules.ts の UPLOAD_PATHS）
  if ("response" in auth) return auth.response;
  if (!shopifyReady()) return NextResponse.json({ error: "Shopify の鍵が設定されていません" }, { status: 503 });
  try {
    const form = await request.formData();
    const file = form.get("image");
    if (!(file instanceof File) || !file.size) return NextResponse.json({ error: "バナーの画像がありません" }, { status: 400 });
    if (file.size > MAX_BYTES) return NextResponse.json({ error: "バナーの画像が大きすぎます（10MB まで）" }, { status: 413 });
    const kind = kindOf(form.get("kind"));
    const code = String(form.get("code") ?? "").trim().slice(0, 20);
    const link = String(form.get("link") ?? "").trim().slice(0, 500);
    if (link && !/^(\/|https:\/\/|shopify:\/\/)/.test(link)) return NextResponse.json({ error: "リンク先は / か https:// で始めてください" }, { status: 400 });
    const targetValue = String(form.get("target") ?? "");
    const filename = bannerImageName(kind, code);
    const image = await uploadBannerImage(new Uint8Array(await file.arrayBuffer()), filename, kind === "youtube" ? "YouTube video" : `${code} release banner`);
    // 上げているあいだに変わっていないよう、書く直前に読み直す
    const { themeId, group, slides } = await current(kind, code);
    const target: Target = targetValue.startsWith("add:")
      ? { mode: "add", index: Number(targetValue.slice(4)) || 0 }
      : { mode: "replace", id: targetValue };
    if (target.mode === "replace" && !slides.some((slide) => slide.id === target.id))
      return NextResponse.json({ error: "差し替えるスライドが見つかりません。読み直してから選んでください" }, { status: 409 });
    await writeHeaderGroup(themeId, applySlide(group, target, { image, link: toThemeLink(link) }, `cardflow_${Date.now()}`));
    const after = await current(kind, code);
    return NextResponse.json({ slides: after.slides, suggested: after.suggested });
  } catch (error) {
    return fail(error);
  }
}

// 並びを変える（PUT { order: [スライドの id…], kind, code }）。画像は上げない
export async function PUT(request: Request) {
  const auth = await requireUser(); // middleware を通らない窓口（lib/auth-rules.ts の UPLOAD_PATHS）
  if ("response" in auth) return auth.response;
  if (!shopifyReady()) return NextResponse.json({ error: "Shopify の鍵が設定されていません" }, { status: 503 });
  try {
    const body = (await request.json().catch(() => ({}))) as { order?: unknown; kind?: unknown; code?: unknown };
    if (!Array.isArray(body.order) || !body.order.every((id) => typeof id === "string"))
      return NextResponse.json({ error: "並びがありません" }, { status: 400 });
    const kind = kindOf(body.kind);
    const code = String(body.code ?? "").trim().slice(0, 20);
    const { themeId, group } = await current(kind, code);
    let next;
    try {
      next = reorderSlides(group, body.order as string[]);
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "並べ替えられません" }, { status: 409 });
    }
    await writeHeaderGroup(themeId, next);
    const after = await current(kind, code);
    return NextResponse.json({ slides: after.slides, suggested: after.suggested });
  } catch (error) {
    return fail(error);
  }
}

// 1枚消す（DELETE { id, kind, code }）。画像のファイルは Shopify に残る
export async function DELETE(request: Request) {
  const auth = await requireUser(); // middleware を通らない窓口（lib/auth-rules.ts の UPLOAD_PATHS）
  if ("response" in auth) return auth.response;
  if (!shopifyReady()) return NextResponse.json({ error: "Shopify の鍵が設定されていません" }, { status: 503 });
  try {
    const body = (await request.json().catch(() => ({}))) as { id?: unknown; kind?: unknown; code?: unknown };
    if (typeof body.id !== "string" || !body.id) return NextResponse.json({ error: "消すスライドがありません" }, { status: 400 });
    const kind = kindOf(body.kind);
    const code = String(body.code ?? "").trim().slice(0, 20);
    // 書く直前に読み直して、そのスライドがまだあるか確かめる
    const { themeId, group } = await current(kind, code);
    let next;
    try {
      next = removeSlide(group, body.id);
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "消せません" }, { status: 409 });
    }
    await writeHeaderGroup(themeId, next);
    const after = await current(kind, code);
    return NextResponse.json({ slides: after.slides, suggested: after.suggested });
  } catch (error) {
    return fail(error);
  }
}
