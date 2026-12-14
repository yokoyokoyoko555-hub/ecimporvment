"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { sendJson } from "@/lib/post-json";
import { buildCustomsCsv, buildShopifyCsv, DEFAULT_SHOPIFY_SETTINGS } from "@/lib/shopify-csv";
import {
  BOX_TYPES, GAMES, japaneseTitle, LANGUAGES, lookupNames, normalizeCardNumber, normalizeSetCode, readImages, suggestCode,
  specialProductSchema, toShopifyItem, type SpecialInput, type SpecialProduct,
} from "@/lib/special-products";
import { ONEPIECE_SETS } from "@/lib/onepiece-sets";
import { PSA_DAILY_LIMIT, type PsaLabel } from "@/lib/psa";
import { loadSettings, saveFile } from "../shopify/browser";

const DEPARTMENTS_KEY = "cardflow.special.departments";

// 入力中は数字も文字のまま持つ
type Form = Omit<SpecialInput, "price" | "overseas_price" | "cost" | "quantity" | "weight" | "images"> &
  Record<"price" | "overseas_price" | "cost" | "quantity" | "weight" | "images", string>;

const emptyForm = (kind: "psa" | "box"): Form => ({
  kind, code: "", game: "ワンピースカード", language: "ja", name: "", name_en: "", set_code: "", card_number: "", features: "",
  cert_number: "", grade: kind === "psa" ? "10" : "", box_type: kind === "box" ? "box" : "", shrink: true, title_ja: "", title_en: "",
  price: "", overseas_price: "", cost: "", quantity: "1", weight: "", images: "",
});

const toForm = (product: SpecialProduct): Form => ({
  ...product,
  price: String(product.price), overseas_price: String(product.overseas_price ?? ""), cost: String(product.cost ?? ""),
  quantity: String(product.quantity), weight: String(product.weight ?? ""), images: product.images.join("\n"),
});

const number = (value: string) => {
  const text = value.normalize("NFKC").replace(/[,¥円\s]/g, "");
  return text === "" ? null : Number(text);
};
const toInput = (form: Form) => ({
  ...form,
  cert_number: form.cert_number.normalize("NFKC").replace(/\s/g, ""),
  code: form.code || suggestCode(form),
  price: number(form.price) ?? 0, overseas_price: number(form.overseas_price), cost: number(form.cost),
  quantity: number(form.quantity) ?? 0, weight: number(form.weight),
  images: readImages(form.images),
});

const message = (error: unknown) => (error instanceof Error ? error.message : "処理に失敗しました");
const yen = (value: number) => `${value.toLocaleString()}円`;
const today = () => new Date().toLocaleDateString("sv-SE").replace(/-/g, "");

async function request(url: string, method: string, body: unknown) {
  const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (response.ok) return response;
  const result = await response.json().catch(() => null);
  throw new Error(result?.error || "処理に失敗しました。時間をおいてやり直してください");
}

const isPsaImage = (line: string) => /\/api\/psa-images\/[0-9a-f]{32}\.jpg$/.test(line);

export function SpecialProducts({ kind, initial, words, psaReady }: {
  kind: "psa" | "box";
  initial: SpecialProduct[];
  words: Record<string, string>;
  psaReady: boolean;
}) {
  const [products, setProducts] = useState(initial);
  const [form, setForm] = useState<Form>(emptyForm(kind));
  const [editing, setEditing] = useState<SpecialProduct | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [departments, setDepartments] = useState({ psa: "", box: "" });
  const [settings, setSettings] = useState(DEFAULT_SHOPIFY_SETTINGS);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [formMessage, setFormMessage] = useState<{ error: boolean; text: string } | null>(null);
  const [exportMessage, setExportMessage] = useState<{ error: boolean; text: string } | null>(null);
  const [label, setLabel] = useState<PsaLabel | null>(null);
  const first = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSettings(loadSettings());
    try {
      const saved = JSON.parse(localStorage.getItem(DEPARTMENTS_KEY) || "{}");
      setDepartments({ psa: String(saved.psa ?? ""), box: String(saved.box ?? "") });
    } catch {
      // 読めないときは空のまま使う
    }
  }, []);

  const set = (change: Partial<Form>) => setForm((current) => ({ ...current, ...change }));

  function changeDepartment(change: Partial<typeof departments>) {
    const next = { ...departments, ...change };
    setDepartments(next);
    try {
      localStorage.setItem(DEPARTMENTS_KEY, JSON.stringify(next));
    } catch {
      // 保存できなくても書き出せる
    }
  }

  // 型番・弾が決まったら、公式の名前を入れる。違う名前にしたいときは、そのあとで直せる
  function commitCode(value: string) {
    const isPsa = form.kind === "psa";
    const code = isPsa ? normalizeCardNumber(value) : normalizeSetCode(value);
    if (code === (isPsa ? form.card_number : form.set_code) && form.name) return;
    const names = lookupNames(form.game, form.kind, code);
    set({
      ...(isPsa ? { card_number: code } : { set_code: code, ...(code.startsWith("ST-") ? { box_type: "deck" as const } : {}) }),
      ...(names ? { name: names[0], name_en: isPsa ? "" : names[1] } : {}),
    });
  }

  const isPsa = kind === "psa";
  const cert = form.cert_number.normalize("NFKC").replace(/\s/g, "");

  async function lookup() {
    if (busy) return;
    setBusy(true);
    setLabel(null);
    setFormMessage(null);
    try {
      const response = await fetch(`/api/special-products/psa/${encodeURIComponent(cert)}`);
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || "PSAで調べられませんでした");
      const next = result as PsaLabel;
      const names = next.found.card_number ? lookupNames(next.found.game ?? form.game, "psa", next.found.card_number) : null;
      // 前のカードの内容が残らないように、わからなかった項目は空にする
      set({ card_number: "", features: "", title_en: "", ...next.found, cert_number: cert, grade: next.grade, name: names?.[0] ?? "" });
      setLabel(next);
    } catch (error) {
      setFormMessage({ error: true, text: message(error) });
      return;
    } finally {
      setBusy(false);
    }
    await loadPsaImages();
  }

  // PSA の写真を取り、鑑定番号・バーコード・QR をぼかしたものを写真の欄の先頭に入れる（前に取った PSA の写真は外す）
  async function loadPsaImages() {
    setBusy(true);
    try {
      const response = await fetch(`/api/special-products/psa/${encodeURIComponent(cert)}/images`, { method: "POST" });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || "PSAの写真を取り込めませんでした");
      setForm((current) => ({
        ...current,
        images: [...(result.urls as string[]), ...current.images.split("\n").map((line) => line.trim()).filter((line) => line && !isPsaImage(line))].join("\n"),
      }));
    } catch (error) {
      setFormMessage({ error: true, text: `写真: ${message(error)}（商品名などは入りました）` });
    } finally {
      setBusy(false);
    }
  }

  const preview = useMemo(() => {
    const parsed = specialProductSchema.safeParse(toInput(form));
    if (!parsed.success) return { ja: japaneseTitle(form), item: null, error: parsed.error.issues[0]?.message };
    const item = toShopifyItem(
      { ...parsed.data, id: "", smaregi_exported_at: null, shopify_exported_at: null, updated_at: "" }, settings, words,
    );
    return { ja: japaneseTitle(parsed.data), item, error: "" };
  }, [form, settings, words]);
  const items = useMemo(
    () => new Map(products.map((product) => [product.id, toShopifyItem(product, settings, words)])),
    [products, settings, words],
  );

  async function save() {
    if (busy) return;
    const parsed = specialProductSchema.safeParse(toInput(form));
    if (!parsed.success) return setFormMessage({ error: true, text: parsed.error.issues[0]?.message || "入力内容を確認してください" });
    setBusy(true);
    try {
      const response = await request(
        editing ? `/api/special-products/${editing.id}` : "/api/special-products", editing ? "PUT" : "POST", parsed.data,
      );
      const { product } = (await response.json()) as { product: SpecialProduct };
      setProducts((current) => editing ? current.map((row) => (row.id === product.id ? product : row)) : [product, ...current]);
      if (!editing) setSelected((current) => new Set(current).add(product.id));
      setFormMessage({ error: false, text: `${product.code} を${editing ? "直しました" : "登録しました"}。` });
      // 続けて登録しやすいように、ゲーム・言語・グレードは残す
      setForm({ ...emptyForm(form.kind), game: form.game, language: form.language, grade: form.grade, box_type: form.box_type });
      setEditing(null);
      setLabel(null);
      first.current?.focus();
    } catch (error) {
      setFormMessage({ error: true, text: message(error) });
    } finally {
      setBusy(false);
    }
  }

  async function remove(product: SpecialProduct) {
    if (busy || !confirm(`${product.code}「${japaneseTitle(product)}」をCardFlowから消しますか？\nスマレジやShopifyに登録した商品は消えません。`)) return;
    setBusy(true);
    try {
      await request(`/api/special-products/${product.id}`, "DELETE", {});
      setProducts((current) => current.filter((row) => row.id !== product.id));
      setSelected((current) => new Set([...current].filter((id) => id !== product.id)));
      if (editing?.id === product.id) startNew();
    } catch (error) {
      setExportMessage({ error: true, text: message(error) });
    } finally {
      setBusy(false);
    }
  }

  function startNew() {
    setEditing(null);
    setForm(emptyForm(kind));
    setLabel(null);
    setFormMessage(null);
  }

  const chosen = products.filter((product) => selected.has(product.id)).reverse();

  async function exportCsv(target: "smaregi" | "shopify") {
    if (busy || !chosen.length) return;
    const column = `${target}_exported_at` as const;
    const name = target === "smaregi" ? "スマレジ" : "Shopify";
    const shopify = chosen.map((product) => items.get(product.id)!);
    const again = chosen.filter((product) => product[column]).length;
    const notes = [again ? `前に${name}用に書き出した商品: ${again}件（もう一度取り込むと、二重になったり在庫数が上書きされたりすることがあります）` : ""];
    if (target === "shopify") {
      const warned = shopify.filter((item) => item.warnings.some((warning) => warning !== "写真なし"));
      const noPhoto = shopify.filter((item) => !item.images.length).length;
      const noStock = shopify.filter((item) => item.qty <= 0).length;
      notes.push(
        warned.length ? `確認が必要な商品: ${warned.length}件（一覧の「確認」の欄）` : "",
        noPhoto ? `写真がない商品: ${noPhoto}件（取り込んだあと、Shopifyの商品の画面で写真を足してください）` : "",
        noStock ? `数が0の商品: ${noStock}件` : "",
      );
    }
    const shown = notes.filter(Boolean);
    if (shown.length && !confirm(`${shown.join("\n")}\n\nこのまま書き出しますか？`)) return;
    setBusy(true);
    setExportMessage(null);
    try {
      const ids = chosen.map((product) => product.id);
      if (target === "smaregi") {
        const response = await request("/api/special-products/smaregi", "POST", { ids, departments });
        saveFile(`smaregi-${kind}-${today()}.csv`, await response.arrayBuffer());
      } else saveFile(`shopify-${kind}-${today()}.csv`, buildShopifyCsv(shopify, settings));
      await sendJson("/api/special-products/exported", { ids, target });
      const now = new Date().toISOString();
      setProducts((current) => current.map((product) => (selected.has(product.id) ? { ...product, [column]: now } : product)));
      setExportMessage({ error: false, text: `${name}用に${ids.length}件を書き出しました。` });
    } catch (error) {
      setExportMessage({ error: true, text: message(error) });
    } finally {
      setBusy(false);
    }
  }

  function exportCustoms() {
    const { csv, missing, count } = buildCustomsCsv(chosen.map((product) => items.get(product.id)!), settings);
    if (!count) return setExportMessage({ error: true, text: "HSコードも原産国も決まっていないので、書き出す商品がありません。" });
    saveFile(`shopify-customs-${kind}-${today()}.csv`, csv);
    setExportMessage({
      error: false,
      text: `税関用に${count}件を書き出しました。${missing.origin ? `日本語版以外の${missing.origin}件は原産国が空なので、Shopifyで入れてください。` : ""}`,
    });
  }

  const query = search.normalize("NFKC").toLowerCase();
  const visible = products.filter((product) =>
    `${product.code} ${japaneseTitle(product)} ${items.get(product.id)?.title}`.normalize("NFKC").toLowerCase().includes(query));
  const pick = (test: (product: SpecialProduct) => boolean) => setSelected(new Set(visible.filter(test).map((product) => product.id)));

  const codeLocked = Boolean(editing?.smaregi_exported_at || editing?.shopify_exported_at);
  const input = (key: keyof Form, label: string, rest: React.ComponentProps<"input"> = {}) => (
    <label>
      {label}
      <input name={key} type="text" autoComplete="off" value={String(form[key])} onChange={(event) => set({ [key]: event.target.value })} {...rest} />
    </label>
  );

  return (
    <div className="shopify special">
      <section className="panel">
        <div className="panelHeader">
          <h2>{editing ? `${editing.code} を直す` : "1. 商品を登録する"}</h2>
          {editing && <button type="button" className="button secondary" onClick={startNew}>直すのをやめる</button>}
        </div>
        <form className="shopifyBody" onSubmit={(event) => { event.preventDefault(); void save(); }}>
          {isPsa && (
            <div className="shopifyActions">
              <button type="button" className="button secondary" disabled={busy || !psaReady || !cert} onClick={() => void lookup()}>鑑定番号をPSAで調べる</button>
              <span className="subtitle">{psaReady ? `鑑定番号を入れて押すと、グレード・型番・英語の商品名と、鑑定番号などをぼかしたPSAの写真が入ります（1枚で2回使います。無料の鍵は1日${PSA_DAILY_LIMIT}回まで）。` : "PSAの鍵（PSA_API_TOKEN）を設定すると使えます。"}</span>
            </div>
          )}
          {label && label.cert === cert && (
            <div className="specialPreview">
              <div><b>PSAのラベル</b>{label.text}</div>
              {[...label.notes, label.grade && label.grade !== form.grade ? `グレードがPSAの記録（${label.grade}）と違います` : ""].filter(Boolean)
                .map((note) => <div key={note} className="warning">確認: {note}</div>)}
            </div>
          )}
          <div className="shopifyFields">
            {isPsa ? (
              <>
                {input("cert_number", "鑑定番号（必須）", { ref: first, inputMode: "numeric", placeholder: "12345678" })}
                {input("grade", "グレード（必須）", { list: "grades" })}
                {input("card_number", "型番", { placeholder: "OP09-119", onBlur: (event) => commitCode(event.target.value) })}
                {input("name", "カード名（必須。型番を入れると自動）")}
                {input("features", "特徴", { placeholder: "スーパーパラレル" })}
              </>
            ) : (
              <>
                <label>
                  種類
                  <select name="box_type" value={form.box_type} onChange={(event) => set({ box_type: event.target.value as Form["box_type"] })}>
                    {Object.entries(BOX_TYPES).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                  </select>
                </label>
                {input("set_code", "弾のコード", { ref: first, list: "sets", placeholder: "OP-18", onBlur: (event) => commitCode(event.target.value) })}
                {input("name", "弾の名前（必須。コードを入れると自動）")}
                {input("name_en", "弾の英語名")}
              </>
            )}
            <label>
              ゲーム
              <select name="game" value={form.game} onChange={(event) => set({ game: event.target.value as Form["game"] })}>
                {GAMES.map((game) => <option key={game}>{game}</option>)}
              </select>
            </label>
            <label>
              言語
              <select name="language" value={form.language} onChange={(event) => set({ language: event.target.value as Form["language"] })}>
                {Object.entries(LANGUAGES).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
              </select>
            </label>
            {input("price", "店頭の価格（円、必須）", { inputMode: "numeric" })}
            {input("overseas_price", "海外の価格（円。空なら店頭と同じ）", { inputMode: "numeric" })}
            {input("cost", "原価（円）", { inputMode: "numeric" })}
            {!isPsa && input("quantity", "数", { inputMode: "numeric" })}
            {input("weight", `重さ（g、梱包込み。空なら${isPsa ? settings.wPsa : settings.wBox}）`, { inputMode: "numeric" })}
            {!isPsa && (
              <label className="shopifyCheck">
                <input name="shrink" type="checkbox" checked={form.shrink} onChange={(event) => set({ shrink: event.target.checked })} />
                シュリンク付き
              </label>
            )}
            {input("code", `商品コード（空なら自動）${codeLocked ? "※書き出したので変えられません" : ""}`, { placeholder: suggestCode(form), disabled: codeLocked })}
            <label className="wide">
              写真（1行に1つ。おちゃのこの画像管理に入れた画像のファイル名か、https:// で始まるURL。空でもよく、あとからShopifyの画面で足せます）
              <textarea name="images" placeholder="psa-12345678.jpg" value={form.images} onChange={(event) => set({ images: event.target.value })} />
            </label>
            {form.images.split("\n").some((line) => isPsaImage(line.trim())) && (
              <div className="wide psaImages">
                {form.images.split("\n").map((line) => line.trim()).filter(isPsaImage).map((url) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <a key={url} href={url} target="_blank" rel="noreferrer"><img src={url} alt="PSAの写真（鑑定番号などをぼかしたもの）" /></a>
                ))}
                <span className="subtitle">鑑定番号・バーコード・QRコードが隠れているか確かめてください。ずれていたら写真の欄から外して、自分で撮った写真を入れてください。</span>
              </div>
            )}
            {input("title_ja", "日本語の商品名を直す（空なら自動）", { maxLength: 85 })}
            {input("title_en", "英語の商品名を直す（空なら自動）", { maxLength: 255 })}
          </div>
          <div className="specialPreview">
            <div><b>スマレジ</b>{preview.ja}</div>
            <div><b>Shopify</b>{preview.item ? preview.item.title : `（${preview.error}）`}</div>
            {preview.item && preview.item.warnings.filter((warning) => warning !== "写真なし").map((warning) => (
              <div key={warning} className="warning">確認: {warning}</div>
            ))}
          </div>
          <div className="shopifyActions">
            <button type="submit" className="button" disabled={busy}>{editing ? "直した内容を保存" : "登録して次へ"}</button>
            {formMessage && <span role="status" className={formMessage.error ? "shopifyError" : undefined}>{formMessage.text}</span>}
          </div>
          <datalist id="grades">{["10", "9", "8", "7", "6", "5", "4", "3", "2", "1"].map((grade) => <option key={grade} value={grade} />)}</datalist>
          <datalist id="sets">{Object.entries(ONEPIECE_SETS).map(([code, [name]]) => <option key={code} value={code}>{name}</option>)}</datalist>
        </form>
      </section>

      <section className="panel">
        <div className="panelHeader"><h2>2. 選んで書き出す（{products.length.toLocaleString()}件）</h2></div>
        <div className="shopifyBody">
          <div className="shopifyFields">
            <label>
              スマレジの部門ID（{isPsa ? "PSA" : "BOX"}）
              <input type="text" inputMode="numeric" value={departments[kind]} onChange={(event) => changeDepartment({ [kind]: event.target.value })} />
            </label>
            <label>
              絞り込み
              <input type="search" placeholder="商品名・商品コード" value={search} onChange={(event) => setSearch(event.target.value)} />
            </label>
          </div>
          <div className="shopifyActions">
            <button type="button" className="button secondary" onClick={() => pick((product) => !product.smaregi_exported_at)}>スマレジにまだの商品を選ぶ</button>
            <button type="button" className="button secondary" onClick={() => pick((product) => !product.shopify_exported_at)}>Shopifyにまだの商品を選ぶ</button>
            <button type="button" className="button secondary" onClick={() => setSelected(new Set())}>選択を外す</button>
          </div>
          <div className="shopifyActions">
            <span className="shopifySummary">{chosen.length.toLocaleString()}件を選択中</span>
            <button type="button" className="button" disabled={busy || !chosen.length} onClick={() => void exportCsv("smaregi")}>スマレジ用CSV</button>
            <button type="button" className="button" disabled={busy || !chosen.length} onClick={() => void exportCsv("shopify")}>Shopify用CSV</button>
            <button type="button" className="button secondary" disabled={busy || !chosen.length} onClick={exportCustoms}>Shopifyの税関用CSV</button>
          </div>
          {exportMessage && <p role="status" className={exportMessage.error ? "shopifyError" : undefined}>{exportMessage.text}</p>}
          {products.length ? (
            <div className="shopifyTable">
              <table>
                <thead><tr><th>選択</th><th>商品コード</th><th>商品名</th><th>店頭</th><th>海外</th><th>数</th><th>書き出し</th><th>確認</th><th /></tr></thead>
                <tbody>
                  {visible.map((product) => {
                    const item = items.get(product.id)!;
                    const state = (at: string | null) => !at ? "まだ" : product.updated_at > at ? "済み（そのあと変更）" : "済み";
                    return (
                      <tr key={product.id}>
                        <td>
                          <input
                            type="checkbox"
                            aria-label={`${product.code}を選ぶ`}
                            checked={selected.has(product.id)}
                            onChange={() => setSelected((current) => {
                              const next = new Set(current);
                              if (!next.delete(product.id)) next.add(product.id);
                              return next;
                            })}
                          />
                        </td>
                        <td>{product.code}</td>
                        <td>{japaneseTitle(product)}<small>{item.title}</small></td>
                        <td className="number">{yen(product.price)}</td>
                        <td className="number">{settings.currency === "JPY" ? yen(Number(item.price)) : `${item.price} ${settings.currency}`}</td>
                        <td className="number">{product.quantity}</td>
                        <td className="state">スマレジ: {state(product.smaregi_exported_at)}<br />Shopify: {state(product.shopify_exported_at)}</td>
                        <td className="warning">{item.warnings.join("、")}</td>
                        <td>
                          <div className="rowButtons">
                            <button
                              type="button" className="button secondary"
                              onClick={() => { setEditing(product); setForm(toForm(product)); setLabel(null); setFormMessage(null); window.scrollTo({ top: 0 }); }}
                            >直す</button>
                            <button type="button" className="button secondary" disabled={busy} onClick={() => void remove(product)}>消す</button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : <p className="empty">まだ商品がありません。</p>}
          <p className="subtitle">
            上乗せ・通貨・HSコード・取り込んだときの状態は、<Link href="/shopify">海外EC（Shopify）</Link>の設定を使います。スマレジのCSVに在庫数は入りません。
          </p>
        </div>
      </section>
    </div>
  );
}
