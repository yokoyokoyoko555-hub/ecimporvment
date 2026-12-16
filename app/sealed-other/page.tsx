import { redirect } from "next/navigation";

// 「未開封品」の1つの画面にまとめる前のURL
export default function Page() {
  redirect("/sealed");
}
