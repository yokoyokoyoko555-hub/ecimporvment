import { redirect } from "next/navigation";

// 「PSA」と「未開封BOX」に分ける前のURL
export default function Page() {
  redirect("/psa");
}
