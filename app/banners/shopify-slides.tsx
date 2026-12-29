"use client";

import { useEffect, useState } from "react";
import { setCollectionPath } from "@/lib/banner";
import { linkError } from "@/lib/slide-link";
import { moveTo } from "@/lib/slide-order";

type SlideView = { id: string; kind: "set" | "youtube" | "other"; code: string; link: string; heading: string; thumb: string };
type Target = { mode: "replace"; id: string } | { mode: "add"; index: number };

const KIND_LABEL = { set: "弾", youtube: "YouTube", other: "店の案内" } as const;
const targetValue = (target: Target) => (target.mode === "replace" ? target.id : `add:${target.index}`);
const slideName = (slide: SlideView, index: number) => `${index + 1}. ${KIND_LABEL[slide.kind]}${slide.code ? ` ${slide.code}` : ""}`;

// 手元の画像は、店のスライドの形（横 2160×840。テーマは 1080:420 の枠に、はみ出す所を切って出す）に真ん中で切りそろえ、JPEG にして送る
const SLIDE_W = 2160;
const SLIDE_H = 840;
const MAX_FILE_BYTES = 30 * 1024 * 1024;
type Upload = { blob: Blob; url: string; name: string; notes: string[] };

async function fitSlide(file: File): Promise<Upload> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error("JPEG・PNG・WebP の画像を選んでください");
  if (file.size > MAX_FILE_BYTES) throw new Error("画像が大きすぎます（30MB まで）");
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("画像を読めませんでした");
  });
  const { width, height } = bitmap;
  const canvas = document.createElement("canvas");
  canvas.width = SLIDE_W;
  canvas.height = SLIDE_H;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("画像を作れませんでした");
  context.fillStyle = "#000"; // 透明な所（PNG）は黒にする
  context.fillRect(0, 0, SLIDE_W, SLIDE_H);
  const scale = Math.max(SLIDE_W / width, SLIDE_H / height);
  context.drawImage(bitmap, (SLIDE_W - width * scale) / 2, (SLIDE_H - height * scale) / 2, width * scale, height * scale);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
  if (!blob) throw new Error("画像を作れませんでした");
  const notes: string[] = [];
  const ratio = width / height / (SLIDE_W / SLIDE_H);
  if (ratio > 1.02) notes.push(`横 2160×縦 840 より横長なので、左右を切りました（元は ${width}×${height}）`);
  if (ratio < 0.98) notes.push(`横 2160×縦 840 より縦長なので、上下を切りました（元は ${width}×${height}）`);
  if (width * scale > width * 2) notes.push(`画像が小さい（元は ${width}×${height}）ので、店では粗く見えることがあります`);
  return { blob, url: URL.createObjectURL(blob), name: file.name, notes };
}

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
  // ドラッグ中のスライドと、つかむ前の並び（枠の外で離したら戻す）
  const [drag, setDrag] = useState<{ id: string; before: string[] | null } | null>(null);
  // リンクを変えているスライド（id と入力中の値）
  const [editing, setEditing] = useState<{ id: string; value: string } | null>(null);
  // 手元の画像（切りそろえたもの）と、そのスライドのリンク・画像の説明
  const [upload, setUpload] = useState<Upload | null>(null);
  const [uploadLink, setUploadLink] = useState("");
  const [uploadAlt, setUploadAlt] = useState("");
  const [fileKey, setFileKey] = useState(0);
  useEffect(() => () => { if (upload) URL.revokeObjectURL(upload.url); }, [upload]);

  // 読み直し・変えたあとの共通: 今のスライドとふだんの差し替え先を入れ直す
  function applyResult(body: { slides: SlideView[]; suggested: Target }) {
    setSlides(body.slides);
    setChoice(targetValue(body.suggested));
    setOrder(null);
    setEditing(null);
  }

  function move(id: string, to: number) {
    if (!slides) return;
    const saved = slides.map((slide) => slide.id);
    const ids = moveTo(order ?? saved, id, to);
    setOrder(ids.join() === saved.join() ? null : ids);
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
      applyResult(body);
      setMessage({ text: "並びを変えました。店のページを開き直すと見られます。" });
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "並べ替えられませんでした", error: true });
    } finally {
      setBusy(false);
    }
  }

  async function remove(slide: SlideView, index: number) {
    if (busy || order) return;
    const name = slideName(slide, index);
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
      applyResult(body);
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
      applyResult(body);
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
    const bad = linkError(link);
    if (bad) return setMessage({ text: bad, error: true });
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
      applyResult(body);
      setMessage({ text: "Shopify のトップに出しました。店のページを開き直すと見られます。" });
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "出せませんでした", error: true });
    } finally {
      setBusy(false);
    }
  }

  // 1枚のリンクだけ変える（画像・並びはそのまま）
  async function saveLink() {
    if (!editing || busy || order || !shown) return;
    const index = shown.findIndex((slide) => slide.id === editing.id);
    if (index < 0) return;
    const value = editing.value.trim();
    const bad = linkError(value);
    if (bad) return setMessage({ text: bad, error: true });
    const goes = value ? `押すと ${value} を開きます` : "押すと全商品の一覧を開きます";
    if (!confirm(`「${slideName(shown[index], index)}」のリンクを変えます（${goes}）。店にすぐ出ます。よろしいですか？`)) return;
    setBusy(true);
    setMessage({ text: "リンクを変えています…" });
    try {
      const response = await fetch("/api/banners/shopify-slides", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: editing.id, link: value, kind, code }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || `リンクを変えられませんでした（HTTP ${response.status}）`);
      applyResult(body);
      setMessage({ text: `「${slideName(shown[index], index)}」のリンクを変えました。店のページを開き直すと見られます。` });
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "リンクを変えられませんでした", error: true });
    } finally {
      setBusy(false);
    }
  }

  async function pickFile(file: File | undefined) {
    setUpload(null);
    if (!file) return;
    try {
      setUpload(await fitSlide(file));
      setMessage(null);
    } catch (error) {
      setFileKey((key) => key + 1);
      setMessage({ text: error instanceof Error ? error.message : "画像を読めませんでした", error: true });
    }
  }

  // 手元の画像を、上で選んだスライドと差し替える／足す（店の案内として。ふだんの差し替え先にはならない）
  async function sendUpload() {
    if (!slides || !upload || !choice || busy || order) return;
    const replacing = slides.find((slide) => slide.id === choice);
    const what = replacing ? `「${replacing.code || KIND_LABEL[replacing.kind]}」のスライドと差し替えます` : "新しいスライドとして足します";
    const value = uploadLink.trim();
    const bad = linkError(value);
    if (bad) return setMessage({ text: bad, error: true });
    const goes = value ? `押すと ${value} を開きます` : "押すと全商品の一覧を開きます";
    if (!confirm(`Shopify のトップに「${upload.name}」を出します（${what}。${goes}）。店にすぐ出ます。よろしいですか？`)) return;
    setBusy(true);
    setMessage({ text: "Shopify に上げています…（30秒ほど）" });
    try {
      const form = new FormData();
      form.set("image", upload.blob, "slide.jpg");
      form.set("source", "upload");
      form.set("alt", uploadAlt.trim());
      form.set("kind", kind);
      form.set("code", code);
      form.set("link", value);
      form.set("target", choice);
      const response = await fetch("/api/banners/shopify-slides", { method: "POST", body: form });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || `出せませんでした（HTTP ${response.status}）`);
      applyResult(body);
      setUpload(null);
      setUploadLink("");
      setUploadAlt("");
      setFileKey((key) => key + 1);
      setMessage({ text: "手元の画像を Shopify のトップに出しました。店のページを開き直すと見られます。" });
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "出せませんでした", error: true });
    } finally {
      setBusy(false);
    }
  }

  const editingIndex = editing && shown ? shown.findIndex((slide) => slide.id === editing.id) : -1;
  const chosenIndex = shown ? shown.findIndex((slide) => slide.id === choice) : -1;

  if (!ready) return <p className="subtitle">Shopify の鍵を設定すると、ここからトップのバナーに出せます。</p>;
  return (
    <div className="bannerSlides">
      <div className="bannerSlidesHead">
        <h3>Shopify のトップに出す</h3>
        <button type="button" className="button secondary" disabled={busy} onClick={() => void load()}>{slides ? "読み直す" : "今のスライドを読む"}</button>
      </div>
      {slides && (
        <>
          <p className="subtitle">差し替えるスライドを選んでください（弾は3枚まで、YouTube は1枚。最初からふだんの差し替え先が選ばれています）。ドラッグ（または ← →）で並びを変え、「消す」でスライドを外せます。「URL を変える」で、押したときに開くページだけを変えられます。</p>
          <div
            className="bannerSlideList"
            role="radiogroup"
            aria-label="差し替えるスライド"
            onDragOver={(event) => { if (drag) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; } }}
            onDrop={(event) => { if (drag) { event.preventDefault(); setDrag(null); } }}
          >
            {(shown ?? []).map((slide, index) => (
              <label
                key={slide.id}
                className={`bannerSlide movable${choice === slide.id ? " picked" : ""}${drag?.id === slide.id ? " dragging" : ""}`}
                draggable={!busy && !editing}
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", slide.id); // Firefox は中身がないとドラッグが始まらない
                  setDrag({ id: slide.id, before: order });
                }}
                onDragEnter={() => { if (drag && drag.id !== slide.id) move(drag.id, index); }}
                onDragEnd={() => { if (drag) { setOrder(drag.before); setDrag(null); } }}
              >
                <span className="bannerSlideTop">
                  <input type="radio" name="slide" checked={choice === slide.id} disabled={!!order} onChange={() => setChoice(slide.id)} />
                  <span className="bannerSlideMove">
                    <button type="button" aria-label="前へ" disabled={busy || index === 0} onClick={(event) => { event.preventDefault(); move(slide.id, index - 1); }}>←</button>
                    <button type="button" aria-label="後ろへ" disabled={busy || index === (shown?.length ?? 0) - 1} onClick={(event) => { event.preventDefault(); move(slide.id, index + 1); }}>→</button>
                    <button type="button" className="bannerSlideRemove" aria-label="このスライドを消す" title={order ? "先に並びを保存するか、元に戻してください" : "このスライドを消す"} disabled={busy || !!order} onClick={(event) => { event.preventDefault(); void remove(slide, index); }}>消す</button>
                  </span>
                </span>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {slide.thumb ? <img src={slide.thumb} alt="" draggable={false} /> : <span className="bannerSlideBlank">画像なし</span>}
                <span className="bannerSlideName">
                  <span>{slideName(slide, index)}{slide.heading ? `「${slide.heading}」` : ""}</span>
                  <button
                    type="button"
                    disabled={busy || !!order}
                    title={order ? "先に並びを保存するか、元に戻してください" : "押したときに開くページを変える"}
                    onClick={(event) => { event.preventDefault(); setEditing({ id: slide.id, value: slide.link }); }}
                  >
                    URL を変える
                  </button>
                </span>
                <span className="bannerSlideLink" title={slide.link || "空のときは全商品の一覧"}>→ {slide.link || "全商品の一覧（空）"}</span>
              </label>
            ))}
            <label className={choice.startsWith("add:") ? "bannerSlide picked" : "bannerSlide"}>
              <input type="radio" name="slide" checked={choice.startsWith("add:")} disabled={!!order} onChange={() => setChoice(choice.startsWith("add:") ? choice : "add:0")} />
              <span className="bannerSlideBlank">＋</span>
              <span>差し替えずに足す（{choice.startsWith("add:") ? `${Number(choice.slice(4)) + 1}枚目` : "先頭"}）</span>
            </label>
          </div>
          {editing && editingIndex >= 0 && shown && (
            <div className="bannerSlideEdit">
              <label className="bannerField">
                <span>「{slideName(shown[editingIndex], editingIndex)}」を押したときに開くページ（/collections/op-18・/pages/shipping・https://… 。空なら全商品の一覧）</span>
                <input
                  autoFocus
                  value={editing.value}
                  placeholder="/collections/op-18"
                  onChange={(event) => setEditing({ id: editing.id, value: event.target.value })}
                  onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void saveLink(); } }}
                />
              </label>
              <div className="bannerSlideEditButtons">
                <button type="button" className="button" disabled={busy || editing.value.trim() === shown[editingIndex].link} onClick={() => void saveLink()}>{busy ? "変えています…" : "この URL にする"}</button>
                <button type="button" className="button secondary" disabled={busy} onClick={() => setEditing(null)}>やめる</button>
              </div>
            </div>
          )}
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
          {!canSend && <p className="subtitle">今のバナーを出すのは、上の「AIで絵を作る」で絵ができてからです。並べ替え・消す・URL を変える・手元の画像を出すは、このままできます。</p>}

          <div className="bannerUpload">
            <h4>手元の画像を出す</h4>
            <p className="subtitle">作ってある画像（JPEG・PNG・WebP）を、上で選んだスライドと差し替えるか、「差し替えずに足す」で足します。横 2160×縦 840（1080×420 の倍）で作ると、そのまま出ます。形が違うときは真ん中で切りそろえます。店の案内として入るので、弾や YouTube のバナーのふだんの差し替え先にはなりません。</p>
            <input key={fileKey} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(event) => void pickFile(event.target.files?.[0])} />
            {upload && (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="bannerUploadPreview" src={upload.url} alt="店に出る形（2160×840）" />
                {upload.notes.map((note) => <p key={note} className="bannerWarn">{note}</p>)}
                <label className="bannerField">
                  <span>押したときに開くページ（/collections/op-18・/pages/shipping・https://… 。空なら全商品の一覧）</span>
                  <input value={uploadLink} placeholder="/collections/single-cards" onChange={(event) => setUploadLink(event.target.value)} />
                </label>
                <label className="bannerField">
                  <span>画像の説明（英語。読み上げと検索用。空なら「TorecaBinks」）</span>
                  <input value={uploadAlt} maxLength={200} placeholder="Inside the TorecaBinks card shop in Ikebukuro, Tokyo" onChange={(event) => setUploadAlt(event.target.value)} />
                </label>
                <button
                  type="button"
                  className="button"
                  disabled={busy || !choice || !!order}
                  title={order ? "先に並びを保存するか、元に戻してください" : undefined}
                  onClick={() => void sendUpload()}
                >
                  {busy ? "出しています…" : choice.startsWith("add:") ? "この画像をスライドに足す" : chosenIndex >= 0 && shown ? `「${slideName(shown[chosenIndex], chosenIndex)}」をこの画像に差し替える` : "選んだスライドをこの画像に差し替える"}
                </button>
              </>
            )}
          </div>
        </>
      )}
      {message && <p className={message.error ? "bannerError" : "subtitle"}>{message.text}</p>}
    </div>
  );
}
