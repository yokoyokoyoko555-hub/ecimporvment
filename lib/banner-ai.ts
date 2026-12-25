import { MAX_AI_NOTE, type BannerPattern } from "./banner";

export { MAX_AI_NOTE };

// バナーの絵を Google Gemini（Nano Banana）で作る。文字は AI に描かせず、CardFlow の型が上に重ねる
// （AI に文字を描かせると、日本語が崩れたり発売日を間違えたりするため）。
// 鍵は GEMINI_API_KEY。版は GEMINI_IMAGE_MODEL（なければ DEFAULT_MODEL）、大きさは GEMINI_IMAGE_SIZE（1K・2K・4K）

export const GEMINI_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/interactions";
export const GEMINI_API_REVISION = "2026-05-20";
export const DEFAULT_MODEL = "gemini-nano-banana-3";
export const DEFAULT_IMAGE_SIZE = "2K";
// バナー（2160×840 = 約 2.57:1）より縦長に作って、真ん中の帯を切り出す
export const AI_ASPECT_RATIO = "16:9";
export const MAX_AI_INPUT_BYTES = 10 * 1024 * 1024;

const IMAGE_SIZES = new Set(["1K", "2K", "4K"]);

export function aiConfig(env: Record<string, string | undefined> = process.env) {
  const key = env.GEMINI_API_KEY?.trim() || "";
  const model = env.GEMINI_IMAGE_MODEL?.trim() || DEFAULT_MODEL;
  const size = env.GEMINI_IMAGE_SIZE?.trim().toUpperCase() || DEFAULT_IMAGE_SIZE;
  return { key, model, size: IMAGE_SIZES.has(size) ? size : DEFAULT_IMAGE_SIZE, ready: Boolean(key) };
}

// 見本は、これまでのトレカビンクスのバナー（OP-18「神の支配」・スタートデッキ「砂漠の王女と海賊たち」）。
// 左に題名、右端にパッケージ、右下に発売日の札を型が重ねるので、そこを空けさせる
const PATTERN_MOOD: Record<BannerPattern, string> = {
  booster:
    "a new booster pack release. Make it dramatic and intense: the main character large and close-up, reaching or striking toward the viewer, with sweeping brush strokes and motion trails around them",
  starter:
    "a new starter deck release. If the image has several characters, keep them all, standing side by side in a row from the center to the right, like a team line-up, larger toward the right",
  youtube: "a YouTube video announcement. Make it lively and eye-catching, with the character large and expressive",
};

/** AI に渡す指示。キャラクターは描き直させず、背景と演出だけを作らせる */
export function buildPrompt(pattern: BannerPattern, note = "") {
  const extra = note.trim().slice(0, MAX_AI_NOTE);
  return [
    `Turn the attached official key visual into the artwork for a wide trading card game shop banner announcing ${PATTERN_MOOD[pattern]}.`,
    "Keep every character from the attached image exactly as drawn: same face, pose, outfit, colors and line art. Do not redraw, replace or add characters.",
    "Composition: the characters fill the center and right of the image, very large, cropped by the frame where needed, like the official card game advertisements.",
    "Background: take the main colors from the attached key visual and push them stronger (for example deep crimson and black, or deep violet and indigo). Add big swirling energy brush strokes, glowing rim light behind the characters, faint large circular emblem or compass-like patterns, grunge and scratched ink textures, floating sparks and particles, and a dark vignette at the edges.",
    "Keep the left 35% of the image calmer and darker, with only background texture and no faces, so a large title can be placed there later.",
    "Keep the far right 15% and the bottom right corner free of faces and important details, because a product package and a release date label will be placed there later.",
    "Keep all important content inside the middle horizontal band; the top and bottom 15% will be cropped.",
    "Rich, high contrast, sharp, premium anime illustration finish.",
    "Do not draw any text, letters, numbers, logos, watermarks, frames, buttons, cards or product packages.",
    extra ? `Additional request from the shop staff: ${extra}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Interactions API に送る中身 */
export function requestBody(model: string, prompt: string, image: { mimeType: string; base64: string }, size = DEFAULT_IMAGE_SIZE) {
  return {
    model,
    input: [
      { type: "text", text: prompt },
      { type: "image", mime_type: image.mimeType, data: image.base64 },
    ],
    response_format: { type: "image", aspect_ratio: AI_ASPECT_RATIO, image_size: size },
  };
}

type Found = { mimeType: string; base64: string };

/** 応答から作った画像を取り出す（steps の model_output → content の image。output_image の形も見る。考え中の絵 thought は使わない） */
export function extractImage(response: unknown): Found | null {
  if (!response || typeof response !== "object") return null;
  const body = response as Record<string, unknown>;
  const direct = asImage(body.output_image);
  if (direct) return direct;
  const steps = Array.isArray(body.steps) ? body.steps : [];
  for (const step of [...steps].reverse()) {
    if (!step || typeof step !== "object") continue;
    const record = step as Record<string, unknown>;
    if (record.type === "thought") continue;
    const content = Array.isArray(record.content) ? record.content : [record.content];
    for (const block of content) {
      const image = asImage(block);
      if (image) return image;
    }
  }
  return null;
}

function asImage(value: unknown): Found | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const data = record.data;
  if (typeof data !== "string" || !data) return null;
  if (record.type !== undefined && record.type !== "image") return null;
  const mime = record.mime_type ?? record.mimeType;
  return { mimeType: typeof mime === "string" && mime.startsWith("image/") ? mime : "image/png", base64: data };
}

/** 失敗のときの、画面に出す短い説明（鍵や中身は出さない） */
export function errorMessage(status: number, body: unknown) {
  const message =
    body && typeof body === "object" && "error" in body && body.error && typeof body.error === "object" && "message" in body.error
      ? String((body.error as { message: unknown }).message)
      : "";
  if (status === 401 || status === 403) return "Gemini の鍵が使えません（GEMINI_API_KEY を確かめてください）";
  if (status === 404) return "Gemini の版が見つかりません（GEMINI_IMAGE_MODEL を確かめてください）";
  if (status === 429) return "Gemini の回数か利用額の上限に達しました。しばらく待ってから作り直してください";
  return `Gemini で絵を作れませんでした（HTTP ${status}${message ? `: ${message.slice(0, 160)}` : ""}）`;
}

export class BannerAiError extends Error {
  constructor(message: string, readonly status = 502) {
    super(message);
  }
}

/** 絵を作る（サーバーで動く） */
export async function generateBannerArt(
  input: { bytes: Uint8Array; mimeType: string; pattern: BannerPattern; note?: string },
  fetcher: typeof fetch = fetch,
  env: Record<string, string | undefined> = process.env,
) {
  const config = aiConfig(env);
  if (!config.ready) throw new BannerAiError("Gemini の鍵（GEMINI_API_KEY）が設定されていません", 503);
  const body = requestBody(config.model, buildPrompt(input.pattern, input.note), {
    mimeType: input.mimeType,
    base64: Buffer.from(input.bytes).toString("base64"),
  }, config.size);
  let response: Response;
  try {
    response = await fetcher(GEMINI_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": config.key, "Api-Revision": GEMINI_API_REVISION },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(180_000),
    });
  } catch (error) {
    console.error("Gemini への接続エラー", error instanceof Error ? error.message : error);
    throw new BannerAiError("Gemini につながりませんでした。もう一度押してください");
  }
  const json = await response.json().catch(() => null);
  if (!response.ok) {
    console.error("Gemini のエラー", response.status, JSON.stringify(json)?.slice(0, 500));
    throw new BannerAiError(errorMessage(response.status, json), response.status === 429 ? 429 : 502);
  }
  const image = extractImage(json);
  if (!image) {
    console.error("Gemini の応答に画像がない", JSON.stringify(json)?.slice(0, 500));
    throw new BannerAiError("Gemini が絵を返しませんでした（絵の中身で断られた可能性があります）。別の絵か、追加の指示を変えて試してください");
  }
  return { ...image, model: config.model };
}
