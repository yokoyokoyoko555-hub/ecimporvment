import { ONEPIECE_NAMES } from "./onepiece-names";
import { normalizeWord } from "./shopify-csv";
import type { SpecialInput } from "./special-products";

// PSA 公式 API。鑑定番号からラベルの内容と写真を調べる。
// 鍵は developer.collectors.com のアプリの鍵（x-api-key で送る）。窓口の場所が変わったときは PSA_API_BASE で変える
// 窓口は GET https://api.collectors.com/v1/developer/certificate/{鑑定番号}（2026-12 の PSA Cert API 1.0.0）

const DEFAULT_BASE = "https://api.collectors.com/";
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

type Json = Record<string, unknown>;
const obj = (value: unknown): Json => (value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {});
const str = (value: unknown) => (typeof value === "string" || typeof value === "number" ? String(value) : "");

/** 新しい窓口（api.collectors.com）の応答を、前の窓口と同じ形（PSACert）に直す */
function fromDeveloperApi(response: Json): Json {
  const spec = obj(response.specDetails);
  const category = obj(spec.categoryDetails);
  const subjects = Array.isArray(spec.subjectDetails) ? spec.subjectDetails.map((item) => str(obj(item).name)).filter(Boolean) : [];
  // 仕様書にない「バラエティ」（ALTERNATE ART など）は、名前に variet を含む項目があれば使う
  const varietyKey = Object.keys(spec).find((key) => /variet/i.test(key) && str(spec[key]));
  const value = typeof response.gradeValue === "number" && response.gradeValue > 0 ? String(response.gradeValue) : "";
  return {
    PSACert: {
      CertNumber: str(response.number),
      Year: str(category.yearIssued),
      Brand: str(category.setName) || str(category.baseSet),
      CardNumber: str(spec.itemNumber),
      Subject: subjects.join(" "),
      Variety: varietyKey ? str(spec[varietyKey]) : "",
      CardGrade: [str(response.gradeShortDescription) || str(response.gradeLongDescription), value].filter(Boolean).join(" "),
    },
  };
}

/** PSA の応答を、登録画面の項目に直す。言い切れない項目は入れずに notes で知らせる */
export function readPsaResponse(body: unknown, cert: string): PsaLabel {
  let response = obj(body);
  if ("number" in response || "specDetails" in response) response = fromDeveloperApi(response);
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
      headers: { "x-api-key": token, Accept: "application/json", "User-Agent": "CardFlow/1.0" },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new PsaError("PSAにつながりません。時間をおいてやり直すか、手で入力してください", 502);
  }
  if (response.status === 429) throw new PsaError(`PSAに問い合わせできる回数（無料は1日${PSA_DAILY_LIMIT}回）を超えました。手で入力してください`, 429);
  if (response.status === 401) throw new PsaError("PSAに鍵を断られました（401）。PSA_API_TOKEN の鍵と、PSA Cert API の承認を確認してください", 502);
  if (response.status === 404 || response.status === 204) throw new PsaError("この鑑定番号はPSAに見つかりません。番号を確認してください", 404);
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
  return readPsaResponse(await callPsa(`v1/developer/certificate/${cert}`, token, request), cert);
}

export type PsaImages = { front?: string; back?: string };

/**
 * PSA が撮ったケースの写真（表・裏）のURL。ないときは空。
 * 新しい窓口は imageDetails: [{ imageSide, imageSize, imageUrl, imageType }] の形（2026-12-18 本物の応答で確認）。
 * 仕様書には値が書かれていないので、応答の中の https の URL を探し、横にある「表かどうか」の印か「面」の文字（imageSide など）、
 * なければ場所の名前（front / back）で表・裏を決める。小さい見本（thumb など）は使わず、大きいもの（large など）を優先する
 */
export function readPsaImages(body: unknown): PsaImages {
  const best: Record<"front" | "back", { url: string; score: number } | undefined> = { front: undefined, back: undefined };
  const sideOf = (text: string) => (/front|obverse/i.test(text) ? "front" : /back|reverse/i.test(text) ? "back" : null);
  const visit = (value: unknown, path: string) => {
    if (Array.isArray(value)) return value.forEach((item, index) => visit(item, `${path}.${index}`));
    if (!value || typeof value !== "object") return;
    const entry = value as Json;
    const frontFlag = Object.keys(entry).find((key) => /front/i.test(key) && typeof entry[key] === "boolean");
    const sideKey = Object.keys(entry).find((key) => /side/i.test(key) && typeof entry[key] === "string");
    // 同じ所にある大きさ・種類の文字（imageSize・imageType など）。URL は入れない
    const labels = Object.entries(entry)
      .filter(([key, item]) => typeof item === "string" && /size|type|kind|variant/i.test(key) && !/^https?:/.test(item as string))
      .map(([, item]) => item as string).join(" ");
    for (const [key, item] of Object.entries(entry)) {
      const where = `${path}.${key}`.toLowerCase();
      if (typeof item !== "string") { visit(item, where); continue; }
      if (!/^https:\/\//.test(item) || /thumb|small|preview/i.test(`${where} ${labels}`)) continue;
      const side = frontFlag ? (entry[frontFlag] ? "front" : "back") : (sideKey && sideOf(entry[sideKey] as string)) || sideOf(where);
      if (!side) continue;
      const score = /large|original|full|high|hires|big/i.test(labels) ? 2 : /medium/i.test(labels) ? 1 : 0;
      const current = best[side];
      if (!current || score > current.score) best[side] = { url: item, score };
    }
  };
  visit(body, "");
  const images: PsaImages = {};
  if (best.front) images.front = best.front.url;
  if (best.back) images.back = best.back.url;
  return images;
}

/** 写真のURLを調べる（1回の問い合わせ） */
export async function lookupPsaImages(cert: string, token: string, request: typeof fetch = fetch) {
  const body = await callPsa(`v1/developer/certificate/${cert}?sections=imaging`, token, request);
  const images = readPsaImages(body);
  // 形がわからないので、取れなかったときは項目の名前と型だけを画面とログに出す（値は出さない）
  if (!images.front && !images.back) {
    // 全体は長いので、一番上の項目の名前と、写真らしい項目（imag・photo・pic を含む名前）の中身の形だけ
    const top = obj(body);
    const imageLike = Object.fromEntries(Object.entries(top).filter(([key]) => /imag|photo|pic/i.test(key)).map(([key, item]) => [key, shape(item)]));
    const seen = `項目: ${Object.keys(top).join(", ") || typeof body} / 写真らしい項目: ${JSON.stringify(imageLike).slice(0, 500)}`;
    console.warn("PSA imaging: 写真の URL が見つからない", seen);
    throw new PsaError(`PSAの応答に写真のURLが見つかりませんでした。写真は自分で撮って入れてください（応答の形: ${seen}）`, 404);
  }
  return images;
}

/** 応答の形（項目の名前と型）だけを取り出す */
function shape(value: unknown, depth = 0, key = ""): unknown {
  // 一覧は先頭の3件まで（表・裏・大きさの違いが見えるように）
  if (Array.isArray(value)) return value.slice(0, 3).map((item) => shape(item, depth + 1));
  if (typeof value === "string") {
    if (/^https?:\/\//.test(value)) return `url(${value.split("?")[0].split("/").slice(-1)[0].replace(/\d{6,}/g, "#")})`;
    // 面・大きさ・種類の短い文字は、そのまま見せる（個人の情報は入らない）
    return /side|size|type|kind/i.test(key) && /^[\w -]{1,20}$/.test(value) ? value : "string";
  }
  if (!value || typeof value !== "object") return typeof value;
  if (depth > 4) return "object";
  return Object.fromEntries(Object.entries(value as Json).map(([name, item]) => [name, shape(item, depth + 1, name)]));
}
