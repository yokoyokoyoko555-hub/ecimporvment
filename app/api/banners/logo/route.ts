import { relayImage } from "@/lib/banner-image";

// バナーの画面: トレカビンクスのロゴ（おちゃのこの店にあるもの）
const BINKS_LOGO_URL = "https://torecabinks.ocnk.net/data/torecabinks/image/logo.png";

export async function GET() {
  return relayImage(BINKS_LOGO_URL);
}
