import { shopifyGraphql } from "./shopify-api";
export { fromThemeLink, linkError, toThemeLink } from "./slide-link";

// バナーの画面から、Shopify のトップのスライド（テーマの sections/header-group.json の binks-slider）に入れる（2026-12-26）。並べ替え・消すもできる。
// スライドは「直近3弾ぐらい＋店の案内＋YouTube の宣伝」（ユーザー決定）。ふだんは差し替え:
//   - 弾のバナー: 同じ弾のスライドがあればそれ、弾のスライドが MAX_SET_SLIDES 枚あれば一番古いもの、なければ弾の先頭に足す
//   - YouTube のバナー: 前の YouTube のスライド、なければ弾のスライドのあとに足す
//   - 店の案内（CardFlow 以外で入れたスライド）は、自分で選ばない限り触らない
// CardFlow が入れた画像は、ファイル名で見分ける（cardflow-set-st-37-<時刻>.jpg・cardflow-youtube-<時刻>.jpg）。
// 手元の画像を上げたスライド（cardflow-upload-<時刻>.jpg）は店の案内として扱い、ふだんの差し替え先にはしない（2026-12-29）。
// ただし、画像の名前で見分けられなくても、リンクが弾の一覧（/collections/op-18 など）なら弾のスライドとして扱う（classifySlide。2026-12-30）。
// スライドごとのリンク（押したときに開くページ）も、ここで変えられる（2026-12-29）。
// binx-global の store/theme.py は、店のスライドを読んでから書くので、ここで入れたスライドを消さない。

export const MAX_SET_SLIDES = 3;
export const SLIDER_TYPE = "binks-slider";
export const HEADER_GROUP = "sections/header-group.json";

export type SlideKind = "set" | "youtube" | "other";
export type Slide = { id: string; image: string; heading: string; text: string; link: string; kind: SlideKind; code: string; stamp: number };
type Block = { type: string; settings?: Record<string, unknown>; disabled?: boolean };
type Section = { type: string; settings?: Record<string, unknown>; blocks?: Record<string, Block>; block_order?: string[] };
export type HeaderGroup = { sections: Record<string, Section>; order: string[]; [key: string]: unknown };

const FILE_PATTERN = /cardflow-(set|youtube)-(?:([a-z]+-\d+)-)?(\d+)\.[a-z]+$/i;

/** 画像の設定（shopify://shop_images/名前）から、CardFlow が入れたスライドかを見分ける */
export function classifyImage(image: string): { kind: SlideKind; code: string; stamp: number } {
  const match = image.match(FILE_PATTERN);
  if (!match) return { kind: "other", code: "", stamp: 0 };
  return { kind: match[1].toLowerCase() as SlideKind, code: (match[2] ?? "").toUpperCase(), stamp: Number(match[3]) };
}

/**
 * 画像の名前で見分けられないスライド（店で入れた・手元の画像を上げた）でも、リンクが弾の一覧（/collections/op-18 など）なら
 * その弾のスライドとして扱う（2026-12-30「1はブースターだけど店の案内になっている」）。同じ弾のバナーを作ればこれと差し替わり、
 * 弾のスライドの数にも入る（時刻はないので一番古い扱い）
 */
export function classifySlide(image: string, link: string): { kind: SlideKind; code: string; stamp: number } {
  const byImage = classifyImage(image);
  if (byImage.kind !== "other") return byImage;
  const set = link.trim().match(/^(?:shopify:\/)?\/collections\/([a-z]{1,4}-?\d{1,2})\/?$/i)?.[1];
  if (!set) return byImage;
  const code = set.toUpperCase().replace(/^([A-Z]+)-?(\d+)$/, (_, prefix: string, number: string) => `${prefix}-${number.padStart(2, "0")}`);
  return { kind: "set", code, stamp: 0 };
}

/** Shopify に上げる画像の名前（見分けるための形） */
export function bannerImageName(kind: "set" | "youtube", code: string, now = Date.now()) {
  const safe = code.trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
  return kind === "set" && safe ? `cardflow-set-${safe}-${now}.jpg` : `cardflow-${kind}-${now}.jpg`;
}

/** 手元の画像を上げるときの名前。弾・YouTube の形にしないので、店の案内（other）になる */
export function uploadImageName(now = Date.now()) {
  return `cardflow-upload-${now}.jpg`;
}

/** JPEG か（画面で 2160×840 の JPEG にしてから送る。ほかの形は受けない） */
export function isJpeg(bytes: Uint8Array) {
  return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

/** Shopify が JSON の先頭に付けるコメントを外す */
export function parseThemeJson(text: string): HeaderGroup {
  return JSON.parse(text.replace(/^\s*\/\*[\s\S]*?\*\//, ""));
}

export function sliderKey(group: HeaderGroup) {
  return group.order.find((key) => group.sections[key]?.type === SLIDER_TYPE) ?? null;
}

export function readSlides(group: HeaderGroup): Slide[] {
  const key = sliderKey(group);
  if (!key) return [];
  const section = group.sections[key];
  return (section.block_order ?? []).flatMap((id) => {
    const block = section.blocks?.[id];
    if (!block || block.type !== "slide") return [];
    const settings = block.settings ?? {};
    const image = String(settings.image ?? "");
    return [{ id, image, heading: String(settings.heading ?? ""), text: String(settings.text ?? ""), link: String(settings.link ?? ""), ...classifySlide(image, String(settings.link ?? "")) }];
  });
}

export type Target = { mode: "replace"; id: string } | { mode: "add"; index: number };

/** ふだんの差し替え先（上の決まり） */
export function suggestTarget(slides: Slide[], kind: "set" | "youtube", code = ""): Target {
  if (kind === "youtube") {
    const old = slides.find((slide) => slide.kind === "youtube");
    if (old) return { mode: "replace", id: old.id };
    const lastSet = slides.map((slide) => slide.kind).lastIndexOf("set");
    return { mode: "add", index: lastSet + 1 };
  }
  const same = code ? slides.find((slide) => slide.kind === "set" && slide.code === code.toUpperCase()) : undefined;
  if (same) return { mode: "replace", id: same.id };
  const sets = slides.filter((slide) => slide.kind === "set");
  if (sets.length >= MAX_SET_SLIDES) return { mode: "replace", id: [...sets].sort((a, b) => a.stamp - b.stamp)[0].id };
  const firstSet = slides.findIndex((slide) => slide.kind === "set");
  return { mode: "add", index: firstSet >= 0 ? firstSet : 0 };
}

/**
 * スライドの並びを変えた形を返す。ids は今のスライドを、新しい並びで全部並べたもの（足す・消すはしない）。
 * スライドでないブロックがあれば、その位置はそのまま
 */
export function reorderSlides(group: HeaderGroup, ids: string[]): HeaderGroup {
  const key = sliderKey(group);
  if (!key) throw new Error("トップのスライドショー（binks-slider）が見つかりません");
  const section = group.sections[key];
  const order = [...(section.block_order ?? [])];
  const isSlide = (id: string) => section.blocks?.[id]?.type === "slide";
  const now = order.filter(isSlide);
  if (ids.length !== now.length || new Set(ids).size !== ids.length || !ids.every((id) => now.includes(id)))
    throw new Error("スライドが変わっています（ほかの人が変えたかもしれません）。読み直してから並べ替えてください");
  const queue = [...ids];
  const next = order.map((id) => (isSlide(id) ? queue.shift()! : id));
  return { ...group, sections: { ...group.sections, [key]: { ...section, block_order: next } } };
}

/**
 * スライドを1枚消した形を返す（ブロックごと外す。Shopify の「ファイル」に上げた画像は残る）。
 * 見つからなければ、ほかの人が変えたとみて止める
 */
export function removeSlide(group: HeaderGroup, id: string): HeaderGroup {
  const key = sliderKey(group);
  if (!key) throw new Error("トップのスライドショー（binks-slider）が見つかりません");
  const section = group.sections[key];
  if (section.blocks?.[id]?.type !== "slide" || !(section.block_order ?? []).includes(id))
    throw new Error("消すスライドが見つかりません（ほかの人が変えたかもしれません）。読み直してください");
  const blocks = { ...(section.blocks ?? {}) };
  delete blocks[id];
  const order = (section.block_order ?? []).filter((blockId) => blockId !== id);
  return { ...group, sections: { ...group.sections, [key]: { ...section, blocks, block_order: order } } };
}

/** スライドのリンクだけを変えた形を返す（画像・見出し・文・並びはそのまま）。見つからなければ止める */
export function setSlideLink(group: HeaderGroup, id: string, link: string): HeaderGroup {
  const key = sliderKey(group);
  if (!key) throw new Error("トップのスライドショー（binks-slider）が見つかりません");
  const section = group.sections[key];
  const block = section.blocks?.[id];
  if (block?.type !== "slide" || !(section.block_order ?? []).includes(id))
    throw new Error("リンクを変えるスライドが見つかりません（ほかの人が変えたかもしれません）。読み直してください");
  const blocks = { ...(section.blocks ?? {}), [id]: { ...block, settings: { ...(block.settings ?? {}), link } } };
  return { ...group, sections: { ...group.sections, [key]: { ...section, blocks } } };
}

/** スライドを差し替える・足した形を返す（見出しと文は空: 絵に文字が入っているため） */
export function applySlide(group: HeaderGroup, target: Target, slide: { image: string; link: string }, newId: string): HeaderGroup {
  const key = sliderKey(group);
  if (!key) throw new Error("トップのスライドショー（binks-slider）が見つかりません");
  const section = group.sections[key];
  const blocks = { ...(section.blocks ?? {}) };
  const order = [...(section.block_order ?? [])];
  const settings = { image: slide.image, heading: "", text: "", link: slide.link };
  if (target.mode === "replace") {
    if (!blocks[target.id]) throw new Error("差し替えるスライドが見つかりません（ほかの人が変えたかもしれません。読み直してください）");
    blocks[target.id] = { ...blocks[target.id], type: "slide", settings, disabled: false };
  } else {
    blocks[newId] = { type: "slide", settings };
    order.splice(Math.max(0, Math.min(target.index, order.length)), 0, newId);
  }
  return { ...group, sections: { ...group.sections, [key]: { ...section, blocks, block_order: order } } };
}

// ---- 店とのやりとり ----

type UserErrors = { userErrors: { message: string }[] };

export async function mainThemeId() {
  const data = await shopifyGraphql<{ themes: { nodes: { id: string }[] } }>("{themes(first:1,roles:[MAIN]){nodes{id}}}");
  const id = data.themes.nodes[0]?.id;
  if (!id) throw new Error("公開中のテーマが見つかりません");
  return id;
}

/** テーマの JSON のファイル（sections/header-group.json・templates/index.json など）を読む */
export async function readThemeJson(themeId: string, filename: string, label: string): Promise<HeaderGroup> {
  const data = await shopifyGraphql<{ theme: { files: { nodes: { body: { content?: string } }[] } } | null }>(
    "query($id:ID!,$f:[String!]!){theme(id:$id){files(first:1,filenames:$f){nodes{body{... on OnlineStoreThemeFileBodyText{content}}}}}}",
    { id: themeId, f: [filename] },
  );
  const content = data.theme?.files.nodes[0]?.body.content;
  if (!content) throw new Error(`テーマの${label}（${filename}）を読めません。連携アプリに read_themes の権限があるか確かめてください`);
  return parseThemeJson(content);
}

export async function writeThemeJson(themeId: string, filename: string, value: HeaderGroup) {
  const data = await shopifyGraphql<{ themeFilesUpsert: { userErrors: { filename?: string; message: string }[] } }>(
    "mutation($t:ID!,$f:[OnlineStoreThemeFilesUpsertFileInput!]!){themeFilesUpsert(themeId:$t,files:$f){upsertedThemeFiles{filename} userErrors{filename code message}}}",
    { t: themeId, f: [{ filename, body: { type: "TEXT", value: JSON.stringify(value, null, 2) } }] },
  );
  const errors = data.themeFilesUpsert.userErrors;
  if (errors.length) throw new Error(`テーマに書けません: ${errors.map((e) => e.message).join(" / ")}`);
}

export const readHeaderGroup = (themeId: string) => readThemeJson(themeId, HEADER_GROUP, "ヘッダー");
export const writeHeaderGroup = (themeId: string, group: HeaderGroup) => writeThemeJson(themeId, HEADER_GROUP, group);

/** 画像を Shopify のファイルに上げ、テーマの設定に入れる値（shopify://shop_images/名前）を返す */
export async function uploadBannerImage(bytes: Uint8Array, filename: string, alt: string, request: typeof fetch = fetch) {
  const staged = await shopifyGraphql<{ stagedUploadsCreate: UserErrors & { stagedTargets: { url: string; resourceUrl: string; parameters: { name: string; value: string }[] }[] } }>(
    "mutation($i:[StagedUploadInput!]!){stagedUploadsCreate(input:$i){stagedTargets{url resourceUrl parameters{name value}} userErrors{field message}}}",
    { i: [{ resource: "IMAGE", filename, mimeType: "image/jpeg", httpMethod: "POST", fileSize: String(bytes.byteLength) }] },
  );
  if (staged.stagedUploadsCreate.userErrors.length) throw new Error(staged.stagedUploadsCreate.userErrors.map((e) => e.message).join(" / "));
  const target = staged.stagedUploadsCreate.stagedTargets[0];
  const form = new FormData();
  for (const parameter of target.parameters) form.append(parameter.name, parameter.value);
  form.append("file", new Blob([new Uint8Array(bytes)], { type: "image/jpeg" }), filename);
  const uploaded = await request(target.url, { method: "POST", body: form, signal: AbortSignal.timeout(60_000) });
  if (!uploaded.ok) throw new Error(`画像を Shopify に上げられません（HTTP ${uploaded.status}）`);

  const created = await shopifyGraphql<{ fileCreate: UserErrors & { files: { id: string }[] } }>(
    "mutation($f:[FileCreateInput!]!){fileCreate(files:$f){files{id} userErrors{field message}}}",
    { f: [{ originalSource: target.resourceUrl, contentType: "IMAGE", alt, filename }] },
  );
  if (created.fileCreate.userErrors.length) throw new Error(created.fileCreate.userErrors.map((e) => e.message).join(" / "));
  const id = created.fileCreate.files[0].id;
  // 処理が終わるまで待つ（ファイル名は、同じ名前があると Shopify が変えることがあるので、できたファイルの URL から取る）
  for (let i = 0; i < 30; i++) {
    const node = await shopifyGraphql<{ node: { fileStatus: string; image: { url: string } | null } | null }>(
      "query($id:ID!){node(id:$id){... on MediaImage{fileStatus image{url}}}}", { id },
    );
    if (node.node?.fileStatus === "FAILED") throw new Error("Shopify が画像を処理できませんでした");
    const url = node.node?.image?.url;
    if (node.node?.fileStatus === "READY" && url) return `shopify://shop_images/${decodeURIComponent(url.split("?")[0].split("/").pop() ?? filename)}`;
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  throw new Error("Shopify の画像の処理が終わりません。少し待ってから読み直してください");
}

/** スライドの小さな画像の URL（画面で見せる用） */
export async function slideThumbnails(slides: Slide[]) {
  const names = slides.map((slide) => slide.image.replace("shopify://shop_images/", "")).filter(Boolean);
  if (!names.length) return {};
  const data = await shopifyGraphql<{ files: { nodes: { image?: { url: string } | null }[] } }>(
    "query($q:String!){files(first:50,query:$q){nodes{... on MediaImage{image{url}}}}}",
    { q: names.map((name) => `filename:${JSON.stringify(name)}`).join(" OR ") },
  );
  const out: Record<string, string> = {};
  for (const node of data.files.nodes) {
    const url = node.image?.url;
    if (!url) continue;
    const name = decodeURIComponent(url.split("?")[0].split("/").pop() ?? "");
    out[`shopify://shop_images/${name}`] = `${url.split("?")[0]}?width=360`;
  }
  return out;
}
