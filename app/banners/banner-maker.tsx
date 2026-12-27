"use client";

import { useEffect, useRef, useState } from "react";
import {
  BANNER_PATTERNS,
  BANNER_SIZES,
  MAX_AI_NOTE,
  MAX_BANNER_CARDS,
  bannerFileName,
  defaultTexts,
  type BannerTitleGroup,
  pickFeaturedCards,
  releaseBadge,
  textFieldLabels,
  type BannerCard,
  type BannerPattern,
  type BannerTarget,
  type BannerTexts,
} from "@/lib/banner";
import { drawBanner, type BannerImages } from "@/lib/banner-draw";
import { hasTransparentEdge, removeWhiteBackground } from "@/lib/banner-cutout";
import { ShopifySlides } from "./shopify-slides";

type BatchInfo = { set_name: string; set_code: string | null; source_type: string };
type OfficialFound = { title: string; url: string; releaseDate: string | null; art: string | null; logo: string | null; pack: string | null };

const TARGETS: BannerTarget[] = ["ochanoko", "shopify"];
const TEXT_KEYS: (keyof BannerTexts)[] = ["game", "title", "code", "badge"];

/** 手元の画像ファイルを読む（同じページの中の画像なので書き出せる） */
function loadFile(file: File | undefined) {
  if (!file) return Promise.resolve(null);
  return loadImage(URL.createObjectURL(file));
}

const CUTOUT_MAX_SIDE = 1600;

/** 白い地の画像（JPG のロゴ・パッケージ）の、ふちの白を透明にした PNG を作る（AI に渡す）。もとから透明があればそのまま */
async function cutoutFile(file: File | undefined): Promise<Blob | null> {
  const image = await loadFile(file);
  if (!file || !image) return null;
  // AI に渡すのに大きすぎないよう、長い辺を CUTOUT_MAX_SIDE までにする（PNG は大きくなりやすく、送る量が増えて失敗しやすい）
  const scale = Math.min(1, CUTOUT_MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.naturalWidth * scale);
  canvas.height = Math.round(image.naturalHeight * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx || !canvas.width || !canvas.height) return file;
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  if (!hasTransparentEdge(pixels.data, canvas.width, canvas.height)) {
    removeWhiteBackground(pixels.data, canvas.width, canvas.height);
    ctx.putImageData(pixels, 0, 0);
  }
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob ?? file), "image/png"));
}

/** 公式サイトの写真を、CardFlow の中継を通して読む（canvas から書き出せるように）。取れなければ null */
async function officialFile(src: string | null) {
  if (!src) return null;
  const response = await fetch(`/api/banners/official/image?src=${encodeURIComponent(src)}`).catch(() => null);
  if (!response?.ok) return null;
  const blob = await response.blob();
  if (!/^image\/(png|jpeg|webp)$/.test(blob.type)) return null;
  return new File([blob], src.split("/").pop() || "official", { type: blob.type });
}

/** 背景を抜いた画像の、確かめ用の小さな表示（市松模様の上に置く） */
function CutoutPreview({ blob, alt = "背景を抜いた画像" }: { blob: Blob | null; alt?: string }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!blob) return setUrl("");
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  if (!url) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="bannerCutout" src={url} alt={alt} />;
}

// 画像は同じサイトから読む（よそのサイトの画像だと書き出せない）。一度読んだものは使い回す
const imageCache = new Map<string, Promise<HTMLImageElement | null>>();
function loadImage(src: string) {
  if (!imageCache.has(src))
    imageCache.set(
      src,
      new Promise((resolve) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => resolve(null);
        image.src = src;
      }),
    );
  return imageCache.get(src)!;
}

export function BannerMaker({ titles, initialBatch, ai, shopifyReady = false }: { titles: BannerTitleGroup[]; initialBatch: string; ai: { ready: boolean; model: string }; shopifyReady?: boolean }) {
  const [pattern, setPattern] = useState<BannerPattern>("booster");
  const [releaseDate, setReleaseDate] = useState("");
  const [art, setArt] = useState<HTMLImageElement | null>(null);
  const [artFile, setArtFile] = useState<File | null>(null);
  // AI で作ったバナーの絵。この上には発売日の札（文字）だけを重ねる
  const [aiArt, setAiArt] = useState<HTMLImageElement | null>(null);
  const [aiNote, setAiNote] = useState("");
  const [generating, setGenerating] = useState(false);
  // 弾の公式ロゴ・パッケージ（背景を抜いた PNG。AI に渡す）
  const [titleLogo, setTitleLogo] = useState<Blob | null>(null);
  const [pack, setPack] = useState<Blob | null>(null);
  // 公式サイトの商品ページ（空なら取込の弾のコードで探す）
  const [officialUrl, setOfficialUrl] = useState("");
  const [officialLoading, setOfficialLoading] = useState(false);
  const [officialNote, setOfficialNote] = useState("");
  // 今入っているものが公式から取ったものか（別の弾を取り直したとき、前の弾の絵が残って混ざらないように消すため。手で入れたものは消さない）
  const fromOfficial = useRef({ art: false, logo: false, pack: false, date: false });
  const [batchId, setBatchId] = useState(initialBatch);
  // タイトル（ワンピース・デジモンなど）を選んでから、そのタイトルの弾を選ぶ
  const [titleKey, setTitleKey] = useState(() => titles.find((title) => title.batches.some((option) => option.id === initialBatch))?.key ?? titles[0]?.key ?? "");
  const titleBatches = titles.find((title) => title.key === titleKey)?.batches ?? [];
  const [batch, setBatch] = useState<BatchInfo | null>(null);
  // 公式から画像を取るとき、URL が空なら使う弾のコード（ワンピースの弾だけ。公式から取れるのはワンピースカードだけ）
  const officialCode = titleKey === "onepiece" ? batch?.set_code?.trim() ?? "" : "";
  const [cards, setCards] = useState<BannerCard[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [texts, setTexts] = useState<Record<BannerTarget, BannerTexts> | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [images, setImages] = useState<Pick<BannerImages, "cards" | "logo">>({ cards: [], logo: null });
  const canvases = useRef<Record<BannerTarget, HTMLCanvasElement | null>>({ ochanoko: null, shopify: null });

  useEffect(() => {
    if (!batchId) return;
    let cancelled = false;
    setLoading(true);
    setError("");
    fetch(`/api/banners/cards?batch=${batchId}`)
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "カードを読めませんでした");
        return body as { batch: BatchInfo; cards: BannerCard[] };
      })
      .then((body) => {
        if (cancelled) return;
        setBatch(body.batch);
        setCards(body.cards);
        setPicked(pickFeaturedCards(body.cards).map((card) => card.id));
      })
      .catch((reason: Error) => !cancelled && setError(reason.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [batchId]);

  // 取込か型を変えたら、文字を最初の形に戻す
  useEffect(() => {
    if (!batch) return;
    setTexts({
      ochanoko: defaultTexts(batch, "ochanoko", pattern, releaseDate),
      shopify: defaultTexts(batch, "shopify", pattern, releaseDate),
    });
    // 発売日は札の文字だけ変える（下の changeDate）ので、ここでは見ない
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batch, pattern]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([Promise.all(picked.map((id) => loadImage(`/api/banners/card-image/${id}`))), loadImage("/api/banners/logo")]).then(
      ([cardImages, logo]) => {
        if (cancelled) return;
        setImages({ cards: cardImages, logo });
        if (cardImages.some((image) => !image)) setError("写真を読めなかったカードがあります。別のカードを選んでください");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [picked]);

  useEffect(() => {
    if (!texts) return;
    const draw = () => {
      for (const target of TARGETS) {
        const canvas = canvases.current[target];
        if (!canvas) continue;
        // ブースター・スターターは AI の絵（まだなければ下見にキービジュアル）。YouTube はカードを並べる型
        drawBanner(canvas, BANNER_SIZES[target], pattern, texts[target], { ...images, art: aiArt ?? art });
      }
    };
    draw();
    // 字の形（フォント）が後から読み込まれたら描き直す
    document.fonts?.ready.then(draw);
  }, [texts, images, pattern, art, aiArt]);

  // キービジュアル・弾の公式ロゴ・パッケージ・店のロゴから、AI でバナーを作る（1回押すごとに Gemini を1回使う）
  const generate = async () => {
    if (!artFile || generating) return;
    setGenerating(true);
    setError("");
    try {
      const form = new FormData();
      form.set("art", artFile);
      form.set("pattern", pattern);
      form.set("note", aiNote);
      if (pattern !== "youtube") {
        if (titleLogo) form.set("title_logo", titleLogo, "title-logo.png");
        if (pack) form.set("package", pack, "package.png");
        form.set("heading", texts?.ochanoko.game ?? "");
        form.set("code", texts?.ochanoko.code ?? "");
      }
      const shopLogo = await fetch("/api/banners/logo").then((response) => (response.ok ? response.blob() : null)).catch(() => null);
      if (shopLogo && /^image\/(png|jpeg|webp)$/.test(shopLogo.type)) form.set("shop_logo", shopLogo, "shop-logo");
      const response = await fetch("/api/banners/generate", { method: "POST", body: form }).catch(() => {
        throw new Error("CardFlow につながりませんでした（通信が切れたか、時間がかかりすぎました）。もう一度押してください");
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        // サーバーの外（Railway の入口）で時間切れになると、説明のない応答が返る
        throw new Error(
          body.error ||
            (response.status === 504 || response.status === 502
              ? `時間がかかりすぎて止まりました（HTTP ${response.status}）。少し待ってからもう一度押してください`
              : `絵を作れませんでした（HTTP ${response.status}）`),
        );
      }
      const image = await loadImage(URL.createObjectURL(await response.blob()));
      if (!image) throw new Error("作った絵を読めませんでした");
      setAiArt(image);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "絵を作れませんでした");
    } finally {
      setGenerating(false);
    }
  };

  // 公式サイトの商品ページから、キービジュアル・弾のロゴ・パッケージをまとめて入れる（発売日が空なら発売日も）
  const takeOfficial = async () => {
    const pageUrl = officialUrl.trim();
    const code = officialCode;
    if (officialLoading || (!pageUrl && !code)) return;
    setOfficialLoading(true);
    setOfficialNote("");
    setError("");
    try {
      const response = await fetch(`/api/banners/official?${pageUrl ? `url=${encodeURIComponent(pageUrl)}` : `code=${encodeURIComponent(code)}`}`).catch(() => {
        throw new Error("CardFlow につながりませんでした。もう一度押してください");
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || `公式サイトを読めませんでした（HTTP ${response.status}）`);
      const found = body as OfficialFound;
      const [artImage, logoImage, packImage] = await Promise.all([officialFile(found.art), officialFile(found.logo), officialFile(found.pack)]);
      if (!artImage && !logoImage && !packImage && !found.releaseDate)
        throw new Error(`「${found.title || found.url}」のページに、使える写真も発売日もありませんでした。手で入れてください`);
      const mark = fromOfficial.current;
      if (artImage || mark.art) {
        setArtFile(artImage);
        setArt(artImage ? await loadFile(artImage) : null);
        mark.art = Boolean(artImage);
      }
      if (logoImage || mark.logo) {
        setTitleLogo(logoImage ? await cutoutFile(logoImage) : null);
        mark.logo = Boolean(logoImage);
      }
      if (packImage || mark.pack) {
        setPack(packImage ? await cutoutFile(packImage) : null);
        mark.pack = Boolean(packImage);
      }
      // 発売日は、空か公式から入れたものだけ書き換える（手で入れた日は変えない）
      const dated = Boolean(found.releaseDate && (!releaseDate || mark.date));
      if (dated || mark.date) {
        changeDate(dated ? found.releaseDate! : "");
        mark.date = dated;
      }
      const got = [artImage && "キービジュアル", logoImage && "ロゴ", packImage && "パッケージ", dated && "発売日"].filter(Boolean);
      const missing = [!artImage && "キービジュアル", !logoImage && "ロゴ", !packImage && "パッケージ"].filter(Boolean);
      setOfficialNote(
        (got.length ? `「${found.title}」の${got.join("・")}を公式から入れました。` : `「${found.title}」から入れたものはありません。`) +
          (missing.length ? `${missing.join("・")}は公式のページにまだありません（発売前の弾など）。手で入れてください。` : ""),
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "公式サイトを読めませんでした");
    } finally {
      setOfficialLoading(false);
    }
  };

  const changeDate = (value: string) => {
    setReleaseDate(value);
    setTexts((current) =>
      current
        ? {
            ochanoko: { ...current.ochanoko, badge: releaseBadge(value, "ochanoko") },
            shopify: { ...current.shopify, badge: releaseBadge(value, "shopify") },
          }
        : current,
    );
  };

  const toggle = (id: string) =>
    setPicked((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : current.length >= MAX_BANNER_CARDS ? current : [...current, id],
    );
  const move = (id: string, step: number) =>
    setPicked((current) => {
      const index = current.indexOf(id);
      const next = index + step;
      if (index < 0 || next < 0 || next >= current.length) return current;
      const copy = [...current];
      [copy[index], copy[next]] = [copy[next], copy[index]];
      return copy;
    });
  const setText = (target: BannerTarget, key: keyof BannerTexts, value: string) =>
    setTexts((current) => (current ? { ...current, [target]: { ...current[target], [key]: value } } : current));
  const download = (target: BannerTarget) => {
    const canvas = canvases.current[target];
    if (!canvas || !texts) return;
    canvas.toBlob(
      (blob) => {
        if (!blob) return setError("書き出せませんでした");
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = bannerFileName(`${batch?.set_code || texts[target].code || ""}_${pattern}`, target);
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 5000);
      },
      "image/jpeg",
      0.92,
    );
  };

  const byId = new Map(cards.map((card) => [card.id, card]));
  return (
    <div className="bannerMaker">
      <section className="panel bannerControls">
        <div className="bannerPatterns" role="radiogroup" aria-label="バナーの型">
          {(Object.keys(BANNER_PATTERNS) as BannerPattern[]).map((key) => (
            <label key={key} className={pattern === key ? "bannerPattern picked" : "bannerPattern"}>
              <input type="radio" name="pattern" checked={pattern === key} onChange={() => setPattern(key)} />
              {BANNER_PATTERNS[key]}
            </label>
          ))}
        </div>
        <div className="bannerPick">
          <label className="bannerField">
            <span>タイトル</span>
            <select
              value={titleKey}
              onChange={(event) => {
                const next = event.target.value;
                setTitleKey(next);
                setBatchId(titles.find((title) => title.key === next)?.batches[0]?.id ?? "");
              }}
            >
              {titles.map((title) => (
                <option key={title.key} value={title.key}>
                  {title.name}（{title.batches.length}弾）
                </option>
              ))}
            </select>
          </label>
          <label className="bannerField">
            <span>弾（カードの写真を使う取込）</span>
            <select value={batchId} onChange={(event) => setBatchId(event.target.value)}>
              {titleBatches.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}（{option.cardCount}枚）
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="bannerUploads">
          <div className="bannerOfficial">
            <label className="bannerField">
              <span>
                ワンピースカード公式の商品ページ（キービジュアル・ロゴ・パッケージと発売日をまとめて取ります
                {officialCode ? `。空のときは弾のコード「${officialCode}」で探します` : ""}）
              </span>
              <input
                type="url"
                value={officialUrl}
                placeholder="https://www.onepiece-cardgame.com/products/op18.html"
                onChange={(event) => setOfficialUrl(event.target.value)}
              />
            </label>
            <button
              type="button"
              className="button secondary"
              disabled={officialLoading || (!officialUrl.trim() && !officialCode)}
              onClick={() => void takeOfficial()}
            >
              {officialLoading ? "取っています…" : "公式から画像を取る"}
            </button>
            {officialNote && <p className="subtitle">{officialNote}</p>}
          </div>
          {pattern !== "youtube" && (
            <label className="bannerField bannerDate">
              <span>発売日</span>
              <input
                type="date"
                value={releaseDate}
                onChange={(event) => {
                  fromOfficial.current.date = false;
                  changeDate(event.target.value);
                }}
              />
            </label>
          )}
          <label className="bannerField">
            <span>キービジュアル（AI の元にする絵）</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={async (event) => {
                const file = event.target.files?.[0];
                fromOfficial.current.art = false;
                setArtFile(file ?? null);
                setArt(await loadFile(file));
              }}
            />
            <CutoutPreview blob={artFile} alt="キービジュアル" />
          </label>
          {pattern !== "youtube" && (
            <label className="bannerField">
              <span>弾の公式ロゴ（白い地は自動で抜いて AI に渡します）</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={async (event) => {
                  fromOfficial.current.logo = false;
                  setTitleLogo(await cutoutFile(event.target.files?.[0]));
                }}
              />
              <CutoutPreview blob={titleLogo} />
            </label>
          )}
          {pattern !== "youtube" && (
            <label className="bannerField">
              <span>パッケージの画像（白い地は自動で抜いて AI に渡します）</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={async (event) => {
                  fromOfficial.current.pack = false;
                  setPack(await cutoutFile(event.target.files?.[0]));
                }}
              />
              <CutoutPreview blob={pack} />
            </label>
          )}
        </div>
        <div className="bannerAi">
          <h3>AI で絵を作る</h3>
          {ai.ready ? (
            <>
              <label className="bannerField">
                <span>AI への追加の指示（なくても作れます。例: もっと青っぽく・炎を足す）</span>
                <input value={aiNote} maxLength={MAX_AI_NOTE} onChange={(event) => setAiNote(event.target.value)} />
              </label>
              <div className="bannerAiActions">
                <button type="button" className="button" disabled={!artFile || generating} onClick={() => void generate()}>
                  {generating ? "作っています…（1分ほど）" : aiArt ? "AIで絵を作り直す" : "AIで絵を作る"}
                </button>
                {!artFile && <span className="subtitle">先に「キービジュアル」を入れてください</span>}
              </div>
            </>
          ) : (
            <p className="subtitle">Gemini の鍵（GEMINI_API_KEY）を設定すると使えます。</p>
          )}
        </div>

        {error && <p className="bannerError">{error}</p>}
        {loading && <p className="subtitle">読み込み中…</p>}

        {texts && (
          <div className="bannerTexts">
            {TARGETS.map((target) => (
              <fieldset key={target}>
                <legend>{target === "ochanoko" ? "おちゃのこ（日本語）" : "Shopify（英語）"}</legend>
                {TEXT_KEYS.filter((key) => pattern === "youtube" || key !== "title").map((key) => (
                  <label key={key} className="bannerField">
                    <span>{textFieldLabels(pattern)[key]}</span>
                    <input value={texts[target][key]} onChange={(event) => setText(target, key, event.target.value)} />
                  </label>
                ))}
              </fieldset>
            ))}
          </div>
        )}

        {pattern === "youtube" && (
        <div className="bannerPicked">
          <h3>並べるカード（{picked.length}/{MAX_BANNER_CARDS}枚。左から順、真ん中がいちばん大きい）</h3>
          <ol>
            {picked.map((id, index) => {
              const card = byId.get(id);
              return (
                <li key={id}>
                  <span>{card ? `${card.cardNumber} ${card.name}${card.rarity ? `【${card.rarity}】` : ""}` : id}</span>
                  <button type="button" className="button secondary" disabled={index === 0} onClick={() => move(id, -1)} aria-label="左へ">←</button>
                  <button type="button" className="button secondary" disabled={index === picked.length - 1} onClick={() => move(id, 1)} aria-label="右へ">→</button>
                  <button type="button" className="button secondary" onClick={() => toggle(id)}>外す</button>
                </li>
              );
            })}
          </ol>
        </div>
        )}
      </section>

      <section className="bannerPreviews">
        {TARGETS.map((target) => (
          <div key={target} className="panel bannerPreview">
            <div className="panelHeader">
              <h2>{BANNER_SIZES[target].label}</h2>
              <button type="button" className="button" disabled={!texts || (pattern !== "youtube" && !aiArt)} onClick={() => download(target)}>
                JPG で保存
              </button>
            </div>
            <canvas ref={(element) => { canvases.current[target] = element; }} aria-label={`${BANNER_SIZES[target].label}のバナー`} />
            {/* スライドの欄は AI の絵がなくても開ける（並べ替え・消すだけでも使う）。今のバナーを出すのは絵ができてから */}
            {target === "shopify" && (
              <ShopifySlides
                kind={pattern === "youtube" ? "youtube" : "set"}
                code={(batch?.set_code || texts?.shopify.code || "").trim()}
                ready={shopifyReady}
                canSend={!!texts && (pattern === "youtube" || !!aiArt)}
                getImage={() => new Promise((resolve) => {
                  const canvas = canvases.current.shopify;
                  if (!canvas) return resolve(null);
                  canvas.toBlob((blob) => resolve(blob), "image/jpeg", 0.92);
                })}
              />
            )}
          </div>
        ))}
      </section>

      {pattern === "youtube" && (
      <section className="panel">
        <div className="panelHeader"><h2>カードを選ぶ</h2></div>
        <div className="bannerCards">
          {cards.filter((card) => card.hasImage).map((card) => (
            <button
              type="button"
              key={card.id}
              className={picked.includes(card.id) ? "bannerCard picked" : "bannerCard"}
              onClick={() => toggle(card.id)}
              title={`${card.cardNumber} ${card.name}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/banners/card-image/${card.id}`} alt={card.name} loading="lazy" />
              <span>{card.cardNumber}{card.rarity ? ` ${card.rarity}` : ""}</span>
            </button>
          ))}
        </div>
      </section>
      )}
    </div>
  );
}
