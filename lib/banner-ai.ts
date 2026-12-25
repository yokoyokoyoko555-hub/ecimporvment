import { MAX_AI_NOTE, type BannerPattern } from "./banner";

export { MAX_AI_NOTE };

// バナーを Google Gemini（Nano Banana）で作る。キービジュアル・弾の公式ロゴ・パッケージ・店のロゴを渡して全体を組ませる。
// 発売日だけは AI に描かせず、CardFlow が文字で重ねる（AI は日付を間違えることがあるため）。
// 鍵は GEMINI_API_KEY。版は GEMINI_IMAGE_MODEL（なければ DEFAULT_MODEL）、大きさは GEMINI_IMAGE_SIZE（1K・2K・4K）

export const GEMINI_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/interactions";
export const GEMINI_API_REVISION = "2026-05-20";
export const DEFAULT_MODEL = "gemini-nano-banana-3";
export const DEFAULT_IMAGE_SIZE = "2K";
// バナー（2160×840 = 約 2.57:1）に近い 21:9 で作り、上下を少しだけ切る。16:9 だと上下 16% ずつ切れて、
// 店のロゴやパッケージが切れた（2026-12-26）。21:9 を断られたら 16:9 で作り直す
export const AI_ASPECT_RATIO = "21:9";
export const FALLBACK_ASPECT_RATIO = "16:9";
const BANNER_RATIO = 2160 / 840;
/** 縦横の比ごとに、バナーにするとき上下それぞれ何 % 切れるか */
export function cropPercent(aspectRatio: string) {
  const [w, h] = aspectRatio.split(":").map(Number);
  return Math.ceil(((1 - w / h / BANNER_RATIO) / 2) * 100);
}
export const MAX_AI_INPUT_BYTES = 10 * 1024 * 1024;

const IMAGE_SIZES = new Set(["1K", "2K", "4K"]);

export function aiConfig(env: Record<string, string | undefined> = process.env) {
  const key = env.GEMINI_API_KEY?.trim() || "";
  const model = env.GEMINI_IMAGE_MODEL?.trim() || DEFAULT_MODEL;
  const size = env.GEMINI_IMAGE_SIZE?.trim().toUpperCase() || DEFAULT_IMAGE_SIZE;
  return { key, model, size: IMAGE_SIZES.has(size) ? size : DEFAULT_IMAGE_SIZE, ready: Boolean(key) };
}

// 見本は、これまでのトレカビンクスのバナー（OP-18「神の支配」・スタートデッキ「砂漠の王女と海賊たち」）。
// AI に、キービジュアル・弾の公式ロゴ・パッケージ・店のロゴ（どれも背景を抜いたもの）を渡し、バナー全体を作らせる。
// 画面が上に重ねるのは発売日の札（文字）だけ（おちゃのこは日本語、Shopify は英語で、日付を間違えないように）
const PATTERN_MOOD: Record<BannerPattern, string> = {
  booster:
    "a new booster pack release. Make it dramatic and intense: the main character large and close-up, reaching or striking toward the viewer, with sweeping brush strokes and motion trails around them",
  starter:
    "a new starter deck release. If the key visual has several characters, keep them all, standing side by side in a row from the center to the right, like a team line-up, larger toward the right",
  youtube: "a YouTube video announcement. Make it lively and eye-catching, with the character large and expressive",
};

/** AI に渡す画像の役目（この順で送る） */
export const AI_IMAGE_ROLES = ["keyVisual", "titleLogo", "package", "shopLogo"] as const;
export type AiImageRole = (typeof AI_IMAGE_ROLES)[number];

const ROLE_GUIDE: Record<AiImageRole, string> = {
  keyVisual:
    "the official key visual. Use its characters exactly as drawn: same face, pose, outfit, colors and line art. Do not redraw, replace or add characters. They fill the center and right of the banner, very large, cropped by the frame where needed.",
  titleLogo:
    "the official title logo of the set, with a transparent background. Place it large on the left side, vertically centered, exactly as given: do not redraw, retype, recolor or distort its letters, and put no box or plate behind it.",
  package:
    "the product package, with a transparent background. Place it near the right edge in the upper-middle area, upright and whole (never cut by the frame), exactly as given, with a soft shadow and no white box behind it. Its bottom must stay above 62% of the image height so it does not reach the release date label. It may overlap the characters slightly.",
  shopLogo: "the shop logo. Place it small in the top-left area, whole and not cut by the frame, exactly as given, without changing it.",
};

export type PromptOptions = { roles: AiImageRole[]; heading?: string; code?: string; note?: string; aspectRatio?: string };

/** AI に渡す指示。画像は roles の順に添える */
export function buildPrompt(pattern: BannerPattern, options: PromptOptions) {
  const extra = (options.note ?? "").trim().slice(0, MAX_AI_NOTE);
  const crop = cropPercent(options.aspectRatio ?? AI_ASPECT_RATIO);
  const heading = (options.heading ?? "").trim().slice(0, 40);
  const code = (options.code ?? "").trim().slice(0, 20);
  const words = [heading && `"${heading}" in small white letters just above the title logo`, code && `"${code}" in bold italic silver letters just below the title logo`].filter(Boolean);
  return [
    `Design a complete wide web shop banner for a trading card game store, announcing ${PATTERN_MOOD[pattern]}.`,
    ...options.roles.map((role, index) => `Image ${index + 1} is ${ROLE_GUIDE[role]}`),
    "Background: match the colors of the key visual and push them stronger (deep and rich, like the official card game advertisements). Add big swirling energy brush strokes, glowing rim light behind the characters, faint large circular emblem patterns, grunge and scratched ink textures, floating sparks and particles, and a dark vignette at the edges.",
    words.length ? `Text: draw only ${words.join(", and ")}. Spell them exactly. Do not draw any other text, letters, numbers or dates.` : "Do not draw any text, letters, numbers or dates other than what is inside the given logos.",
    `The top and bottom ${crop}% of the image will be cropped away. Keep every logo, the text and the package whole and at least ${crop + 5}% away from the top and bottom edges and 3% away from the left and right edges; fill the cropped areas only with background.`,
    `Keep the bottom-right corner (the right 34% of the width and the bottom ${crop + 22}% of the height) free of logos, text, the package and faces, because a release date label will be placed there later.`,
    "Rich, high contrast, sharp, premium anime illustration finish. No frames, buttons, watermarks or trading cards.",
    extra ? `Additional request from the shop staff: ${extra}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Interactions API に送る中身 */
export function requestBody(model: string, prompt: string, images: { mimeType: string; base64: string }[], size = DEFAULT_IMAGE_SIZE, aspectRatio = AI_ASPECT_RATIO) {
  return {
    model,
    input: [{ type: "text", text: prompt }, ...images.map((image) => ({ type: "image", mime_type: image.mimeType, data: image.base64 }))],
    response_format: { type: "image", aspect_ratio: aspectRatio, image_size: size },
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
  if (RETRY_STATUSES.has(status)) return `Gemini が混み合っていて作れませんでした（HTTP ${status}。何度か試しても同じでした）。少し待ってからもう一度押してください`;
  return `Gemini で絵を作れませんでした（HTTP ${status}${message ? `: ${message.slice(0, 160)}` : ""}）`;
}

export class BannerAiError extends Error {
  constructor(message: string, readonly status = 502) {
    super(message);
  }
}

/** 絵を作る（サーバーで動く）。images の先頭はキービジュアル */
export async function generateBannerArt(
  input: { images: { role: AiImageRole; bytes: Uint8Array; mimeType: string }[]; pattern: BannerPattern; heading?: string; code?: string; note?: string },
  fetcher: typeof fetch = fetch,
  env: Record<string, string | undefined> = process.env,
) {
  const config = aiConfig(env);
  if (!config.ready) throw new BannerAiError("Gemini の鍵（GEMINI_API_KEY）が設定されていません", 503);
  const images = AI_IMAGE_ROLES.flatMap((role) => input.images.filter((image) => image.role === role));
  const encoded = images.map((image) => ({ mimeType: image.mimeType, base64: Buffer.from(image.bytes).toString("base64") }));
  const bodyFor = (aspectRatio: string) =>
    requestBody(
      config.model,
      buildPrompt(input.pattern, { roles: images.map((image) => image.role), heading: input.heading, code: input.code, note: input.note, aspectRatio }),
      encoded,
      config.size,
      aspectRatio,
    );
  let aspectRatio = AI_ASPECT_RATIO;
  // Gemini は混んでいると 500・503 を返したり、時間がかかりすぎたり、絵のない応答を返したりすることがある。
  // そのときは、時間の残り（route の maxDuration 200 秒の内側）がある限り、少し待って自動でやり直す
  const started = clock.now();
  let last: BannerAiError | null = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const remaining = TOTAL_BUDGET_MS - (clock.now() - started);
    if (attempt > 1 && remaining < MIN_RETRY_MS) break;
    if (attempt > 1) await clock.sleep(RETRY_WAIT_MS);
    const result = await callOnce(fetcher, config.key, bodyFor(aspectRatio), Math.min(ATTEMPT_TIMEOUT_MS, remaining));
    if ("image" in result) return { ...result.image, model: config.model, attempts: attempt, aspectRatio };
    last = result.error;
    // 21:9 を断られたら、待たずに 16:9 で作り直す
    if (result.badAspect && aspectRatio !== FALLBACK_ASPECT_RATIO) {
      console.error("Gemini が縦横の比を断った。16:9 で作り直す", result.error.message);
      aspectRatio = FALLBACK_ASPECT_RATIO;
      continue;
    }
    if (!result.retry) break;
    console.error(`Gemini ${attempt} 回目は失敗。やり直す`, result.error.message);
  }
  throw last ?? new BannerAiError("Gemini で絵を作れませんでした");
}

/** 1回のやり直しまでの待ち・回数・時間 */
export const MAX_ATTEMPTS = 3;
const TOTAL_BUDGET_MS = 185_000;
const ATTEMPT_TIMEOUT_MS = 150_000;
const MIN_RETRY_MS = 45_000;
const RETRY_WAIT_MS = 2_000;
/** やり直すと通ることがある HTTP の状態 */
const RETRY_STATUSES = new Set([500, 502, 503, 504]);

export type Clock = { now: () => number; sleep: (ms: number) => Promise<void> };
const realClock: Clock = { now: () => Date.now(), sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) };
let clock: Clock = realClock;
/** テスト用: 時計と待ちを差しかえる（引数なしで元に戻す） */
export function setClockForTest(next: Clock = realClock) {
  clock = next;
}

type Attempt = { image: Found } | { error: BannerAiError; retry: boolean; badAspect?: boolean };

async function callOnce(fetcher: typeof fetch, key: string, body: unknown, timeoutMs: number): Promise<Attempt> {
  let response: Response;
  try {
    response = await fetcher(GEMINI_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key, "Api-Revision": GEMINI_API_REVISION },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    console.error("Gemini への接続エラー", error instanceof Error ? `${error.name}: ${error.message}` : error);
    return {
      error: new BannerAiError(
        timedOut ? "Gemini の返事が時間内に来ませんでした（混んでいるようです）。少し待ってからもう一度押してください" : "Gemini につながりませんでした。もう一度押してください",
        504,
      ),
      retry: true,
    };
  }
  const json = await response.json().catch(() => null);
  if (!response.ok) {
    console.error("Gemini のエラー", response.status, JSON.stringify(json)?.slice(0, 500));
    return {
      error: new BannerAiError(errorMessage(response.status, json), response.status === 429 ? 429 : 502),
      retry: RETRY_STATUSES.has(response.status),
      badAspect: response.status === 400 && /aspect/i.test(JSON.stringify(json) ?? ""),
    };
  }
  const image = extractImage(json);
  if (!image) {
    console.error("Gemini の応答に画像がない", JSON.stringify(json)?.slice(0, 500));
    return {
      error: new BannerAiError("Gemini が絵を返しませんでした（何度か試しても同じでした。絵の中身で断られた可能性があります）。追加の指示を変えるか、別の絵で試してください"),
      retry: true,
    };
  }
  return { image };
}
