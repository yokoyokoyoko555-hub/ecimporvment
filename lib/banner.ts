import { rarityRank } from "./product-sort";

// バナー（新弾ブースター・新スターターの発売、YouTube の告知。おちゃのこ 1080×420・Shopify 2160×840）の、画面に依らない決まり

export const BANNER_SIZES = {
  ochanoko: { width: 1080, height: 420, label: "おちゃのこ（1080×420）" },
  shopify: { width: 2160, height: 840, label: "Shopify（2160×840）" },
} as const;
export type BannerTarget = keyof typeof BANNER_SIZES;

export const MAX_BANNER_CARDS = 5;
/** AI への追加の指示の長さ */
export const MAX_AI_NOTE = 300;

export type BannerCard = {
  id: string;
  cardNumber: string;
  variationCode: string;
  name: string;
  rarity: string | null;
  isParallel: boolean;
  hasImage: boolean;
};

export type BannerTexts = { game: string; title: string; code: string; badge: string };

// 作れるバナーの型: 新弾（ブースター）の発売・新しいスタートデッキの発売・YouTube の告知
export const BANNER_PATTERNS = {
  booster: "新弾ブースター発売",
  starter: "新スターター発売",
  youtube: "YouTube 告知",
} as const;
export type BannerPattern = keyof typeof BANNER_PATTERNS;

/** 文字の欄の名前（型ごとに意味が違う） */
export function textFieldLabels(pattern: BannerPattern): Record<keyof BannerTexts, string> {
  if (pattern === "youtube")
    return { game: "上の大きい文字（見出し）", title: "下の大きい文字（デッキ名など）", code: "真ん中の文字", badge: "右下の文字" };
  return { game: "ロゴの上の小さい文字（AI が描きます）", title: "大きい文字（弾の名前）", code: "弾のコード（AI がロゴの下に描きます）", badge: "札の文字（発売日。画面が重ねます）" };
}

/** 発売日の札の文字 */
export function releaseBadge(date: string, target: BannerTarget) {
  const match = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return target === "shopify" ? "Coming soon" : "近日発売";
  const [, year, month, day] = match.map(Number);
  if (target === "shopify") {
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return `Release ${months[month - 1]} ${day}, ${year}`;
  }
  return `${year}年${month}月${day}日発売`;
}

/** 目立つカードを選ぶ: レア度の高い順、同じ番号のカードは1枚だけ、写真のあるものだけ */
export function pickFeaturedCards(cards: BannerCard[], count = MAX_BANNER_CARDS): BannerCard[] {
  const sorted = cards
    .filter((card) => card.hasImage)
    .sort(
      (a, b) =>
        rarityRank(a.rarity) - rarityRank(b.rarity) ||
        Number(b.isParallel) - Number(a.isParallel) ||
        a.cardNumber.localeCompare(b.cardNumber, "ja", { numeric: true }),
    );
  const seen = new Set<string>();
  const picked: BannerCard[] = [];
  for (const card of sorted) {
    if (seen.has(card.cardNumber)) continue;
    seen.add(card.cardNumber);
    picked.push(card);
    if (picked.length >= count) break;
  }
  return picked;
}

/** 弾の名前から [ST-37] のようなコードを外す */
export function plainSetName(setName: string, setCode: string | null) {
  let name = setName.replace(/\s*[［\[【(（][^］\]】)）]*[］\]】)）]\s*$/, "").trim();
  if (setCode) name = name.replace(setCode, "").trim();
  return name || setName;
}

// ---- バナーの画面の「タイトル」→「弾」の選び方 ----
export type BannerBatchOption = { id: string; label: string; cardCount: number };
export type BannerTitleGroup = { key: string; name: string; batches: BannerBatchOption[] };
type BatchRow = { id: string; set_name: string; set_code: string | null; card_count: number; source_type: string; title_key: string; title_name: string; created_at: string };

// 弾の種類の並び: ブースター（ワンピースの OP・デジモンの BT）→エクストラ（EB・EX）→スターター（ST）→そのほか（アルファベット順）
const CODE_KIND_ORDER = ["OP", "BT", "EB", "EX", "ST"];
const FIRST_TITLE = "onepiece";

/** 弾のコードの種類と番号（OP-18 → OP・18）。読めなければ null */
function codeParts(code: string | null) {
  const match = (code ?? "").normalize("NFKC").toUpperCase().match(/^([A-Z]+)\s*-?\s*(\d+)/);
  return match ? { kind: match[1], number: Number(match[2]) } : null;
}
const kindRank = (kind: string) => (CODE_KIND_ORDER.includes(kind) ? CODE_KIND_ORDER.indexOf(kind) : CODE_KIND_ORDER.length);

/** 取込を「タイトル」（ワンピース・デジモンなど）ごとに分け、弾は種類ごとに番号の新しい順に並べる。
 *  タイトルはワンピースを先に、ほかは新しく取り込んだ順。弾のコードがない取込は最後に、新しく取り込んだ順 */
export function groupBannerBatches(batches: BatchRow[]): BannerTitleGroup[] {
  const groups = new Map<string, { name: string; latest: string; rows: BatchRow[] }>();
  for (const batch of batches) {
    const group = groups.get(batch.title_key) ?? { name: batch.title_name || batch.title_key, latest: batch.created_at, rows: [] };
    if (batch.created_at > group.latest) group.latest = batch.created_at;
    group.rows.push(batch);
    groups.set(batch.title_key, group);
  }
  return [...groups.entries()]
    .sort(([keyA, a], [keyB, b]) => Number(keyB === FIRST_TITLE) - Number(keyA === FIRST_TITLE) || b.latest.localeCompare(a.latest))
    .map(([key, group]) => ({
      key,
      name: group.name,
      batches: group.rows
        .sort((a, b) => {
          const left = codeParts(a.set_code);
          const right = codeParts(b.set_code);
          if (left && right && left.kind !== right.kind) return kindRank(left.kind) - kindRank(right.kind) || left.kind.localeCompare(right.kind);
          if (left && right && left.number !== right.number) return right.number - left.number;
          if (Boolean(left) !== Boolean(right)) return left ? -1 : 1;
          return b.created_at.localeCompare(a.created_at);
        })
        .map((batch) => ({
          id: batch.id,
          label: `${batch.set_code ? `${batch.set_code} ` : ""}${plainSetName(batch.set_name, batch.set_code)}${batch.source_type.startsWith("manual:") ? "（手入力）" : ""}`,
          cardCount: batch.card_count,
        })),
    }));
}

const GAME_LABELS: Record<string, string> = {
  onepiece: "ONE PIECE CARD GAME",
  digimon: "DIGIMON CARD GAME",
  lorcana: "Disney LORCANA",
  harrypotter: "HARRY POTTER",
  haikyu: "HAIKYU!! VOLLEY CARD GAME",
  "xross-stars": "XROSS STARS",
};

export function gameLabel(sourceType: string) {
  const key = sourceType.replace(/^manual:/, "");
  return GAME_LABELS[key] ?? "TRADING CARD GAME";
}

/** 最初に入れておく文字（画面で書き換えられる） */
export function defaultTexts(
  batch: { set_name: string; set_code: string | null; source_type: string },
  target: BannerTarget,
  pattern: BannerPattern = "booster",
  releaseDate = "",
): BannerTexts {
  const code = batch.set_code?.trim() || "";
  const english = target === "shopify";
  if (pattern === "youtube")
    return english
      ? { game: "NEW VIDEO", title: plainSetName(batch.set_name, batch.set_code), code: "Gameplay & Guide", badge: "Watch now!" }
      : { game: "新しい動画を公開！", title: plainSetName(batch.set_name, batch.set_code), code: "対戦＆解説", badge: "クリックして再生!!" };
  const game = gameLabel(batch.source_type);
  const starter = pattern === "starter";
  return {
    game: starter ? `${game}  ${english ? "STARTER DECK" : "スタートデッキ"}` : game,
    title: english ? (starter ? "NEW STARTER DECK" : "NEW BOOSTER PACK") : plainSetName(batch.set_name, batch.set_code).replace(/^スタートデッキ\s*/, ""),
    code,
    badge: releaseBadge(releaseDate, target),
  };
}

/** カードを扇形に並べる位置（1080×420 の座標）。真ん中のカードがいちばん前・大きい */
export function cardLayout(count: number, centerX = 790, span = 470, maxHeight = 330, centerY = 218) {
  if (count <= 0) return [];
  const spread = count === 1 ? 0 : Math.min(118, span / (count - 1));
  const middle = (count - 1) / 2;
  return Array.from({ length: count }, (_, index) => {
    const offset = index - middle;
    const distance = Math.abs(offset);
    const height = maxHeight - distance * (maxHeight * 0.1);
    return {
      index,
      x: centerX + offset * spread,
      y: centerY + distance * 14,
      height,
      width: (height * 63) / 88,
      angle: offset * 7,
      z: 10 - distance,
    };
  });
}

/** 画像を中継してよい URL か（https で、内側のネットワークではない） */
export function isFetchableImageUrl(value: string | null | undefined) {
  if (!value) return false;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return false;
    const host = url.hostname.toLowerCase();
    if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return false;
    if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
      const [a, b] = host.split(".").map(Number);
      if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31))
        return false;
    }
    if (host.includes(":")) return false; // IPv6 の直書きは通さない
    return true;
  } catch {
    return false;
  }
}

export function bannerFileName(code: string, target: BannerTarget) {
  const safe = (code || "banner").replace(/[^A-Za-z0-9_-]+/g, "");
  return `${safe || "banner"}_${target}.jpg`;
}

/**
 * 弾のコード（OP18・op-18・ST-37）から、Shopify の弾の一覧のパス（/collections/op-18）を作る。
 * 一覧の handle は「小文字の種類-2桁の番号」（lib/shopify-set-collections.ts）。形が違えば空
 */
export function setCollectionPath(code: string) {
  const match = code.trim().toUpperCase().match(/^([A-Z]+)-?(\d{1,3})$/);
  return match ? `/collections/${match[1].toLowerCase()}-${match[2].padStart(2, "0")}` : "";
}
