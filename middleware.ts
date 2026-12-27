import { NextResponse, type NextRequest } from "next/server";
import { findSessionUser, SESSION_COOKIE } from "@/lib/auth";
import { isPublicPath } from "@/lib/auth-rules";

// 画面もAPIも、ログインしていなければここで止める。公開するものは lib/auth-rules.ts に書く
export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (isPublicPath(pathname)) return NextResponse.next();
  if (await findSessionUser(request.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();
  if (pathname.startsWith("/api/"))
    return NextResponse.json(
      { error: "ログインの期限が切れています。ページを読み込み直して、ログインしてください" },
      { status: 401 },
    );
  const login = request.nextUrl.clone();
  login.pathname = "/login";
  login.search = "";
  if (pathname !== "/" && request.method === "GET") login.searchParams.set("next", pathname + search);
  return NextResponse.redirect(login, 303);
}

export const config = {
  runtime: "nodejs",
  // ファイルを受け取る窓口（lib/auth-rules.ts の UPLOAD_PATHS）は外す。ログインは窓口の中で確かめる
  matcher: ["/((?!_next/static/|_next/image|favicon.ico$|api/banners/generate$|api/banners/shopify-slides$|api/special-products/images$|api/settings/product-codes/import$|api/converters/ochanoko-to-smaregi$).*)"],
};
