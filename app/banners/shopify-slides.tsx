"use client";

import { useState } from "react";

type SlideView = { id: string; kind: "set" | "youtube" | "other"; code: string; link: string; heading: string; thumb: string };
type Target = { mode: "replace"; id: string } | { mode: "add"; index: number };

const KIND_LABEL = { set: "弾", youtube: "YouTube", other: "店の案内" } as const;
const targetValue = (target: Target) => (target.mode === "replace" ? target.id : `add:${target.index}`);

/** Shopify のトップのスライドに、今のバナー（Shopify 2160×840）を入れる。ふだんは差し替え（弾は3枚まで・YouTube は1枚） */
export function ShopifySlides({ kind, code, ready, getImage }: { kind: "set" | "youtube"; code: string; ready: boolean; getImage: () => Promise<Blob | null> }) {
  const [slides, setSlides] = useState<SlideView[] | null>(null);
  const [choice, setChoice] = useState("");
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);

  const defaultLink = kind === "set" && code ? `/collections/${code.toLowerCase()}` : "";

  async function load() {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/banners/shopify-slides?kind=${kind}&code=${encodeURIComponent(code)}`);
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || `読めませんでした（HTTP ${response.status}）`);
      setSlides(body.slides);
      setChoice(targetValue(body.suggested));
      setLink((current) => current || defaultLink);
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "読めませんでした", error: true });
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    if (!slides || !choice || busy) return;
    const replacing = slides.find((slide) => slide.id === choice);
    const what = replacing ? `「${replacing.code || KIND_LABEL[replacing.kind]}」のスライドと差し替えます` : "新しいスライドとして足します";
    if (!confirm(`Shopify のトップに、今のバナーを出します（${what}）。店にすぐ出ます。よろしいですか？`)) return;
    setBusy(true);
    setMessage({ text: "Shopify に上げています…（30秒ほど）" });
    try {
      const image = await getImage();
      if (!image) throw new Error("バナーの画像を作れませんでした");
      const form = new FormData();
      form.set("image", image, "banner.jpg");
      form.set("kind", kind);
      form.set("code", code);
      form.set("link", link.trim());
      form.set("target", choice);
      const response = await fetch("/api/banners/shopify-slides", { method: "POST", body: form });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || `出せませんでした（HTTP ${response.status}）`);
      setSlides(body.slides);
      setChoice(targetValue(body.suggested));
      setMessage({ text: "Shopify のトップに出しました。店のページを開き直すと見られます。" });
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "出せませんでした", error: true });
    } finally {
      setBusy(false);
    }
  }

  if (!ready) return <p className="subtitle">Shopify の鍵を設定すると、ここからトップのバナーに出せます。</p>;
  return (
    <div className="bannerSlides">
      <div className="bannerSlidesHead">
        <h3>Shopify のトップに出す</h3>
        <button type="button" className="button secondary" disabled={busy} onClick={() => void load()}>{slides ? "読み直す" : "今のスライドを読む"}</button>
      </div>
      {slides && (
        <>
          <p className="subtitle">差し替えるスライドを選んでください（弾は3枚まで、YouTube は1枚。最初からふだんの差し替え先が選ばれています）。</p>
          <div className="bannerSlideList" role="radiogroup" aria-label="差し替えるスライド">
            {slides.map((slide, index) => (
              <label key={slide.id} className={choice === slide.id ? "bannerSlide picked" : "bannerSlide"}>
                <input type="radio" name="slide" checked={choice === slide.id} onChange={() => setChoice(slide.id)} />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {slide.thumb ? <img src={slide.thumb} alt="" /> : <span className="bannerSlideBlank">画像なし</span>}
                <span>{index + 1}. {KIND_LABEL[slide.kind]}{slide.code ? ` ${slide.code}` : ""}{slide.heading ? `「${slide.heading}」` : ""}</span>
              </label>
            ))}
            <label className={choice.startsWith("add:") ? "bannerSlide picked" : "bannerSlide"}>
              <input type="radio" name="slide" checked={choice.startsWith("add:")} onChange={() => setChoice(choice.startsWith("add:") ? choice : "add:0")} />
              <span className="bannerSlideBlank">＋</span>
              <span>差し替えずに足す（{choice.startsWith("add:") ? `${Number(choice.slice(4)) + 1}枚目` : "先頭"}）</span>
            </label>
          </div>
          <label className="bannerField">
            <span>押したときに開くページ（{kind === "youtube" ? "YouTube の動画の URL" : "弾の一覧"}）</span>
            <input value={link} placeholder={kind === "youtube" ? "https://www.youtube.com/watch?v=..." : "/collections/op-19"} onChange={(event) => setLink(event.target.value)} />
          </label>
          <button type="button" className="button" disabled={busy || !choice} onClick={() => void send()}>
            {busy ? "出しています…" : "Shopify のトップに出す"}
          </button>
        </>
      )}
      {message && <p className={message.error ? "bannerError" : "subtitle"}>{message.text}</p>}
    </div>
  );
}
