import { NextResponse } from "next/server";
import { isFetchableImageUrl } from "./banner";

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/** バナーに使う画像を、同じ場所から読めるように中継する（よそのサイトの画像は canvas から書き出せないため） */
export async function relayImage(sourceUrl: string | null | undefined) {
  if (!sourceUrl || !isFetchableImageUrl(sourceUrl))
    return NextResponse.json({ error: "使えない画像のURLです" }, { status: 400 });
  try {
    const response = await fetch(sourceUrl, {
      headers: { "User-Agent": "CardFlow/0.1 (+banner maker)" },
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return NextResponse.json({ error: `画像を取れませんでした（HTTP ${response.status}）` }, { status: 502 });
    const type = response.headers.get("content-type") || "";
    if (!type.toLowerCase().startsWith("image/")) return NextResponse.json({ error: "画像ではありません" }, { status: 502 });
    const image = new Uint8Array(await response.arrayBuffer());
    if (image.byteLength > MAX_IMAGE_BYTES) return NextResponse.json({ error: "画像が大きすぎます" }, { status: 413 });
    return new NextResponse(image, {
      headers: { "Content-Type": type, "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" },
    });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "画像を取れませんでした" }, { status: 502 });
  }
}
