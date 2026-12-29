import { requireUser } from "@/lib/auth";
import { NextResponse } from "next/server";
import { shopifyReady } from "@/lib/shopify-api";
import {
  applySlide, bannerImageName, fromThemeLink, isJpeg, linkError, removeSlide, reorderSlides, setSlideLink, toThemeLink, mainThemeId, readHeaderGroup, readSlides,
  slideThumbnails, suggestTarget, uploadBannerImage, uploadImageName, writeHeaderGroup, type Target,
} from "@/lib/shopify-theme-banner";

export const maxDuration = 120;
const MAX_BYTES = 10 * 1024 * 1024;

// バナーの画面: Shopify のトップのスライドを読む（GET）・差し替える／足す（POST。作ったバナーか、手元の画像）・
// 並べ替える（PUT）・リンクだけ変える（PATCH）・消す（DELETE）
async function current(kind: "set" | "youtube", code: string) {
  const themeId = await mainThemeId();
  const group = await readHeaderGroup(themeId);
  const slides = readSlides(group);
  const thumbs = await slideThumbnails(slides).catch(() => ({} as Record<string, string>));
  // 画面にはリンクを /collections/… の形で見せる（テーマの中は shopify://collections/…）
  return { themeId, group, slides: slides.map((slide) => ({ ...slide, link: fromThemeLink(slide.link), thumb: thumbs[slide.image] ?? "" })), suggested: suggestTarget(slides, kind, code) };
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
    const link = String(form.get("link") ?? "").trim();
    const badLink = linkError(link);
    if (badLink) return NextResponse.json({ error: badLink }, { status: 400 });
    const targetValue = String(form.get("target") ?? "");
    // source=upload: 手元の画像（画面で 2160×840 の JPEG にしてある）。店の案内として上げ、ふだんの差し替え先にはしない
    const uploaded = form.get("source") === "upload";
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (uploaded && !isJpeg(bytes)) return NextResponse.json({ error: "画像を読めませんでした。JPEG・PNG・WebP の画像を選び直してください" }, { status: 400 });
    const filename = uploaded ? uploadImageName() : bannerImageName(kind, code);
    const alt = uploaded
      ? String(form.get("alt") ?? "").trim().slice(0, 200) || "TorecaBinks"
      : kind === "youtube" ? "YouTube video" : `${code} release banner`;
    const image = await uploadBannerImage(bytes, filename, alt);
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

// 1枚のリンク（押したときに開くページ）だけ変える（PATCH { id, link, kind, code }）。空なら全商品の一覧
export async function PATCH(request: Request) {
  const auth = await requireUser(); // middleware を通らない窓口（lib/auth-rules.ts の UPLOAD_PATHS）
  if ("response" in auth) return auth.response;
  if (!shopifyReady()) return NextResponse.json({ error: "Shopify の鍵が設定されていません" }, { status: 503 });
  try {
    const body = (await request.json().catch(() => ({}))) as { id?: unknown; link?: unknown; kind?: unknown; code?: unknown };
    if (typeof body.id !== "string" || !body.id) return NextResponse.json({ error: "リンクを変えるスライドがありません" }, { status: 400 });
    const link = typeof body.link === "string" ? body.link.trim() : "";
    const badLink = linkError(link);
    if (badLink) return NextResponse.json({ error: badLink }, { status: 400 });
    const kind = kindOf(body.kind);
    const code = String(body.code ?? "").trim().slice(0, 20);
    // 書く直前に読み直して、そのスライドがまだあるか確かめる
    const { themeId, group } = await current(kind, code);
    let next;
    try {
      next = setSlideLink(group, body.id, toThemeLink(link));
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "リンクを変えられません" }, { status: 409 });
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
