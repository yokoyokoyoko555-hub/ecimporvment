"use client";

import { useState } from "react";
import { setCollectionPath } from "@/lib/banner";

type SlideView = { id: string; kind: "set" | "youtube" | "other"; code: string; link: string; heading: string; thumb: string };
type Target = { mode: "replace"; id: string } | { mode: "add"; index: number };

const KIND_LABEL = { set: "弾", youtube: "YouTube", other: "店の案内" } as const;
const targetValue = (target: Target) => (target.mode === "replace" ? target.id : `add:${target.index}`);

/**
 * Shopify のトップのスライドに、今のバナー（Shopify 2160×840）を入れる。ふだんは差し替え（弾は3枚まで・YouTube は1枚）。
 * canSend が false（AI の絵がまだ）でも、読む・並べ替え・消すはできる
 */
export function ShopifySlides({ kind, code, ready, canSend, getImage }: { kind: "set" | "youtube"; code: string; ready: boolean; canSend: boolean; getImage: () => Promise<Blob | null> }) {
  const [slides, setSlides] = useState<SlideView[] | null>(null);
  const [choice, setChoice] = useState("");
  // 押したときに開くページ。弾のバナーはふだん今の弾の一覧（弾を変えたらついていく）。手で書いたら、その弾（YouTube）のあいだだけそれを使う
  const linkKey = kind === "youtube" ? "youtube" : `set:${code}`;
  const [customLink, setCustomLink] = useState<{ key: string; value: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  // 並べ替え中の並び（slides の id）。店の並びと同じなら null
  const [order, setOrder] = useState<string[] | null>(null);
  const shown = slides && order ? order.map((id) => slides.find((slide) => slide.id === id)!).filter(Boolean) : slides;

  function move(index: number, step: -1 | 1) {
    if (!slides) return;
    const ids = (order ?? slides.map((slide) => slide.id)).slice();
    const to = index + step;
    if (to < 0 || to >= ids.length) return;
    [ids[index], ids[to]] = [ids[to], ids[index]];
    setOrder(ids.join() === slides.map((slide) => slide.id).join() ? null : ids);
  }

  async function saveOrder() {
    if (!order || busy) return;
    if (!confirm("Shopify のトップのスライドを、この並びにします。店にすぐ出ます。よろしいですか？")) return;
    setBusy(true);
    setMessage({ text: "並びを変えています…" });
    try {
      const response = await fetch("/api/banners/shopify-slides", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order, kind, code }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || `並べ替えられませんでした（HTTP ${response.status}）`);
      setSlides(body.slides);
      setChoice(targetValue(body.suggested));
      setOrder(null);
      setMessage({ text: "並びを変えました。店のページを開き直すと見られます。" });
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "並べ替えられませんでした", error: true });
    } finally {
      setBusy(false);
    }
  }

  async function remove(slide: SlideView, index: number) {
    if (busy || order) return;
    const name = `${index + 1}. ${KIND_LABEL[slide.kind]}${slide.code ? ` ${slide.code}` : ""}`;
    if (!confirm(`「${name}」のスライドを Shopify のトップから消します。店にすぐ出ます。よろしいですか？`)) return;
    setBusy(true);
    setMessage({ text: "消しています…" });
    try {
      const response = await fetch("/api/banners/shopify-slides", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: slide.id, kind, code }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || `消せませんでした（HTTP ${response.status}）`);
      setSlides(body.slides);
      setChoice(targetValue(body.suggested));
      setMessage({ text: `「${name}」を消しました。店のページを開き直すと見られます。` });
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "消せませんでした", error: true });
    } finally {
      setBusy(false);
    }
  }

  const defaultLink = kind === "set" ? setCollectionPath(code) : "";
  const link = customLink && customLink.key === linkKey ? customLink.value : defaultLink;

  async function load() {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/banners/shopify-slides?kind=${kind}&code=${encodeURIComponent(code)}`);
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || `読めませんでした（HTTP ${response.status}）`);
      setSlides(body.slides);
      setChoice(targetValue(body.suggested));
      setOrder(null);
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "読めませんでした", error: true });
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    if (!slides || !choice || busy || !canSend) return;
    const replacing = slides.find((slide) => slide.id === choice);
    const what = replacing ? `「${replacing.code || KIND_LABEL[replacing.kind]}」のスライドと差し替えます` : "新しいスライドとして足します";
    const goes = link.trim() ? `押すと ${link.trim()} を開きます` : "押すと全商品の一覧を開きます";
    if (!confirm(`Shopify のトップに、今のバナーを出します（${what}。${goes}）。店にすぐ出ます。よろしいですか？`)) return;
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
          <p className="subtitle">差し替えるスライドを選んでください（弾は3枚まで、YouTube は1枚。最初からふだんの差し替え先が選ばれています）。← → で並びを変え、「消す」でスライドを外せます。</p>
          <div className="bannerSlideList" role="radiogroup" aria-label="差し替えるスライド">
            {(shown ?? []).map((slide, index) => (
              <label key={slide.id} className={choice === slide.id ? "bannerSlide picked" : "bannerSlide"}>
                <span className="bannerSlideTop">
                  <input type="radio" name="slide" checked={choice === slide.id} disabled={!!order} onChange={() => setChoice(slide.id)} />
                  <span className="bannerSlideMove">
                    <button type="button" aria-label="前へ" disabled={busy || index === 0} onClick={(event) => { event.preventDefault(); move(index, -1); }}>←</button>
                    <button type="button" aria-label="後ろへ" disabled={busy || index === (shown?.length ?? 0) - 1} onClick={(event) => { event.preventDefault(); move(index, 1); }}>→</button>
                    <button type="button" className="bannerSlideRemove" aria-label="このスライドを消す" title={order ? "先に並びを保存するか、元に戻してください" : "このスライドを消す"} disabled={busy || !!order} onClick={(event) => { event.preventDefault(); void remove(slide, index); }}>消す</button>
                  </span>
                </span>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {slide.thumb ? <img src={slide.thumb} alt="" /> : <span className="bannerSlideBlank">画像なし</span>}
                <span>{index + 1}. {KIND_LABEL[slide.kind]}{slide.code ? ` ${slide.code}` : ""}{slide.heading ? `「${slide.heading}」` : ""}</span>
              </label>
            ))}
            <label className={choice.startsWith("add:") ? "bannerSlide picked" : "bannerSlide"}>
              <input type="radio" name="slide" checked={choice.startsWith("add:")} disabled={!!order} onChange={() => setChoice(choice.startsWith("add:") ? choice : "add:0")} />
              <span className="bannerSlideBlank">＋</span>
              <span>差し替えずに足す（{choice.startsWith("add:") ? `${Number(choice.slice(4)) + 1}枚目` : "先頭"}）</span>
            </label>
          </div>
          {order && (
            <div className="bannerSlideOrder">
              <span>並びを変えました。まだ店には出ていません。</span>
              <button type="button" className="button" disabled={busy} onClick={() => void saveOrder()}>{busy ? "変えています…" : "この並びで保存"}</button>
              <button type="button" className="button secondary" disabled={busy} onClick={() => setOrder(null)}>元に戻す</button>
            </div>
          )}
          <label className="bannerField">
            <span>押したときに開くページ（{kind === "youtube" ? "YouTube の動画の URL" : "弾の一覧。弾を選び直すと、その弾の一覧に変わります"}）</span>
            <input value={link} placeholder={kind === "youtube" ? "https://www.youtube.com/watch?v=..." : "/collections/op-19"} onChange={(event) => setCustomLink({ key: linkKey, value: event.target.value })} />
          </label>
          <button
            type="button"
            className="button"
            disabled={busy || !choice || !!order || !canSend}
            title={!canSend ? "先に AI で絵を作ってください" : order ? "先に並びを保存するか、元に戻してください" : undefined}
            onClick={() => void send()}
          >
            {busy ? "出しています…" : "Shopify のトップに出す"}
          </button>
          {!canSend && <p className="subtitle">今のバナーを出すのは、上の「AIで絵を作る」で絵ができてからです。並べ替え・消すはこのままできます。</p>}
        </>
      )}
      {message && <p className={message.error ? "bannerError" : "subtitle"}>{message.text}</p>}
    </div>
  );
}
