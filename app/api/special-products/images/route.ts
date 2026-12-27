import { requireUser } from "@/lib/auth";
import { NextResponse } from "next/server";
import { imageUrl, MAX_UPLOAD_BYTES, MAX_UPLOAD_FILES, ProductImageError, saveProductImage } from "@/lib/product-images";
import { publicOrigin } from "@/lib/public-origin";
import { fail } from "@/lib/special-products-db";

// 写真をアップロードして保存し、公開の URL を返す（未開封品などの写真の欄に入れる）
export async function POST(request: Request) {
  const auth = await requireUser(); // middleware を通らない窓口（lib/auth-rules.ts の UPLOAD_PATHS）
  if ("response" in auth) return auth.response;
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return fail("写真を受け取れませんでした", 400);
  }
  const files = form.getAll("files").filter((value): value is File => value instanceof File && value.size > 0);
  if (!files.length) return fail("写真を選んでください", 400);
  if (files.length > MAX_UPLOAD_FILES) return fail(`写真は一度に${MAX_UPLOAD_FILES}枚までです`, 400);
  const tooBig = files.find((file) => file.size > MAX_UPLOAD_BYTES);
  if (tooBig) return fail(`「${tooBig.name}」が大きすぎます（${MAX_UPLOAD_BYTES / 1024 / 1024}MBまで）`, 400);
  try {
    const origin = publicOrigin(request);
    const urls: string[] = [];
    for (const file of files) urls.push(imageUrl(origin, await saveProductImage(Buffer.from(await file.arrayBuffer()), "upload")));
    return NextResponse.json({ urls });
  } catch (error) {
    if (error instanceof ProductImageError) return fail(error.message, 400);
    console.error(error);
    return fail("写真を保存できませんでした", 500);
  }
}
