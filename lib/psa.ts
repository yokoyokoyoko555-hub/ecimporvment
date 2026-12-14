import { ONEPIECE_NAMES } from "./onepiece-names";
import { normalizeWord } from "./shopify-csv";
import type { SpecialInput } from "./special-products";

// PSA 公式 API。鑑定番号からラベルの内容と写真を調べる。
// 鍵は developer.collectors.com のアプリの鍵（x-api-key で送る）。窓口の場所が変わったときは PSA_API_BASE で変える

const DEFAULT_BASE = "https://api.psacard.com/publicapi/";
const base = () => (process.env.PSA_API_BASE?.trim() || DEFAULT_BASE).replace(/\/?$/, "/");
// 無料の鍵で1日に問い合わせできる回数
export const PSA_DAILY_LIMIT = 25;

export type PsaLabel = {
  cert: string;
  text: string; // ケースのラベルと見比べるための文
  grade: string; // 数字で読めないとき（Authentic など）は空
  found: Partial<Pick<SpecialInput, "game" | "language" | "card_number" | "features" | "title_en">>;
  notes: string[];
};

export class PsaError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

const GAMES: [RegExp, SpecialInput["game"]][] = [
  [/ONE PIECE/, "ワンピースカード"], [/POK[EÉ]MON/, "ポケモンカード"], [/DRAGON BALL/, "ドラゴンボール"],
  [/DIGIMON/, "デジモンカードゲーム"], [/YU-?GI-?OH/, "遊戯王"], [/LORCANA/, "ディズニー・ロルカナ"],
];
const nameKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");

/** PSA の応答を、登録画面の項目に直す。言い切れない項目は入れずに notes で知らせる */
export function readPsaResponse(body: unknown, cert: string): PsaLabel {
  const response = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const data = response.PSACert && typeof response.PSACert === "object" ? (response.PSACert as Record<string, unknown>) : null;
  if (response.IsValidRequest === false) throw new PsaError("鑑定番号の形が正しくありません", 404);
  if (!data) {
    if (/no data found/i.test(String(response.ServerMessage))) throw new PsaError("この鑑定番号はPSAに見つかりません。番号を確認してください", 404);
    throw new PsaError("PSAの応答を読めませんでした。手で入力してください", 502);
  }
  const get = (key: string) => normalizeWord(data[key] ?? "").toUpperCase();
  // 違う番号の内容を入れないように、返ってきた番号を確かめる
  if (get("CertNumber").replace(/^0+/, "") !== cert.replace(/^0+/, ""))
    throw new PsaError("PSAから違う鑑定番号の内容が返りました。手で入力してください", 502);

  const [year, brand, number, subject, variety] = ["Year", "Brand", "CardNumber", "Subject", "Variety"].map(get);
  const gradeText = get("CardGrade") || get("GradeDescription");
  const grade = gradeText.match(/(?:^|\s)(10|[1-9](?:\.5)?)$/)?.[1] ?? "";
  const found: PsaLabel["found"] = {};
  const notes: string[] = [];
  if (!grade) notes.push(`グレードを数字で読めません（${gradeText || "空"}）`);

  const game = GAMES.find(([pattern]) => pattern.test(brand))?.[1];
  if (game) found.game = game;
  else notes.push("ゲームを選んでください");
  if (/JAPANESE/.test(brand)) found.language = "ja";
  else if (/CHINESE/.test(brand)) found.language = "zh";
  else if (/KOREAN/.test(brand)) found.language = "ko";
  else {
    found.language = "en";
    notes.push("ラベルに言語がないので英語版にしました。現物を確認してください");
  }

  if (game === "ワンピースカード") {
    const set = brand.match(/\b(OP|ST|EB|PRB)-?(\d{2})(?!\d)/);
    const candidate = /^[A-Z]+\d*-\d{3}$/.test(number) ? number
      : set && /^\d{1,3}$/.test(number) ? `${set[1]}${set[2]}-${number.padStart(3, "0")}` : "";
    const official = ONEPIECE_NAMES[candidate];
    // 別の弾の番号を持つ再録カードがあるので、公式の英語名とラベルの名前が合うときだけ使う
    const [left, right] = [nameKey(official?.[1] ?? ""), nameKey(subject)];
    if (left && right && (left.includes(right) || right.includes(left))) found.card_number = candidate;
    else notes.push("型番を決められません。カードを見て入力してください");
  } else if (number) found.card_number = number;

  if (variety === "ALTERNATE ART") found.features = "パラレル";
  else if (variety) notes.push(`特徴を入力してください（PSAの表記: ${variety}）`);

  // 英語の商品名は「ラベルの名前 PSA グレード」（例: 2026 ONE PIECE JAPANESE EB04-... #001 JEWELRY BONNEY ALTERNATE ART PSA 10）
  const labelName = [year, brand, number && `#${number}`, subject, variety].filter(Boolean).join(" ");
  if (labelName && grade) found.title_en = `${labelName} PSA ${grade}`.slice(0, 255);
  return { cert, text: [labelName, gradeText].filter(Boolean).join(" "), grade, found, notes };
}

async function callPsa(path: string, token: string, request: typeof fetch) {
  let response: Response;
  try {
    response = await request(base() + path, {
      // 新しいポータルの鍵は x-api-key。前の形（bearer）も一緒に送っておく
      headers: { "x-api-key": token, Authorization: `bearer ${token}`, Accept: "application/json", "User-Agent": "CardFlow/1.0" },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new PsaError("PSAにつながりません。時間をおいてやり直すか、手で入力してください", 502);
  }
  if (response.status === 429) throw new PsaError(`PSAに問い合わせできる回数（無料は1日${PSA_DAILY_LIMIT}回）を超えました。手で入力してください`, 429);
  if (response.status === 204) throw new PsaError("この鑑定番号はPSAに見つかりません。番号を確認してください", 404);
  if (response.status === 403) {
    // 鍵が断られたのか、PSA の手前の防御（Cloudflare）にサーバーごと止められたのかを、返ってきた中身で見分ける
    const body = (await response.text().catch(() => "")).trim();
    const blocked = response.headers.has("cf-mitigated") || /^</.test(body);
    const said = body.replace(/<(script|style)[\s\S]*?<\/\1>|<[^>]*>/gi, " ").replace(/\s+/g, " ").trim().slice(0, 200);
    console.error("PSA 403", { blocked, ray: response.headers.get("cf-ray"), said });
    if (/approved customers/i.test(said))
      throw new PsaError("PSAの利用の承認がまだ下りていません。承認されるまでは手で入力してください", 502);
    throw new PsaError(
      blocked
        ? `PSAの防御の仕組みに、CardFlowのサーバーからの接続が止められました（403）。鍵の間違いではなさそうです。手で入力してください。PSAの返事: ${said || "なし"}`
        : `PSAに断られました（403）。鍵の貼り間違いか、利用の許可がまだの可能性があります。PSAの返事: ${said || "なし"}`,
      502,
    );
  }
  // PSA は鍵が違うときも 500 を返す
  if (!response.ok) throw new PsaError(`PSAがエラーを返しました（${response.status}）。続くときは PSA_API_TOKEN の鍵を確認してください`, 502);
  return response.json().catch(() => null);
}

/** PSA に問い合わせる。送るのは鑑定番号だけ */
export async function lookupPsaCert(cert: string, token: string, request: typeof fetch = fetch) {
  return readPsaResponse(await callPsa(`cert/GetByCertNumber/${cert}`, token, request), cert);
}

export type PsaImages = { front?: string; back?: string };

/** PSA が撮ったケースの写真（表・裏）のURL。ないときは空 */
export function readPsaImages(body: unknown): PsaImages {
  const images: PsaImages = {};
  for (const entry of Array.isArray(body) ? body : []) {
    if (!entry || typeof entry !== "object") continue;
    const { IsFrontImage, ImageURL } = entry as Record<string, unknown>;
    if (typeof ImageURL !== "string" || !/^https:\/\//.test(ImageURL)) continue;
    images[IsFrontImage ? "front" : "back"] ??= ImageURL;
  }
  return images;
}

/** 写真のURLを調べる（1回の問い合わせ） */
export async function lookupPsaImages(cert: string, token: string, request: typeof fetch = fetch) {
  return readPsaImages(await callPsa(`cert/GetImagesByCertNumber/${cert}`, token, request));
}
