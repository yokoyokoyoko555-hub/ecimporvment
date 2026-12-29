"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { sendJson } from "@/lib/post-json";
import { buildCustomsCsv, buildShopifyCsv, DEFAULT_SHOPIFY_SETTINGS } from "@/lib/shopify-csv";
import {
  BOX_TYPES, type BoxType, GAMES, isNumberedType, japaneseTitle, LANGUAGES, lookupNames, normalizeCardNumber, normalizeSetCode, notCards, readImages, suggestCode,
  specialProductSchema, toShopifyItem, type SpecialInput, type SpecialProduct,
} from "@/lib/special-products";
import { ONEPIECE_SETS } from "@/lib/onepiece-sets";
import type { PsaLabel } from "@/lib/psa";
import { loadSettings, saveFile } from "../shopify/browser";
import { BulkOthers } from "./bulk-others";
import { BulkSealed } from "./bulk-sealed";


// 入力中は数字も文字のまま持つ
type Form = Omit<SpecialInput, "price" | "overseas_price" | "cost" | "quantity" | "weight" | "images"> &
  Record<"price" | "overseas_price" | "cost" | "quantity" | "weight" | "images", string>;

const emptyForm = (kind: "psa" | "box", boxType: BoxType | "" = kind === "box" ? "box" : ""): Form => ({
  kind, code: "", game: "ワンピースカード", language: "ja", name: "", name_en: "", set_code: "", card_number: "", features: "",
  cert_number: "", grade: "", box_type: boxType, shrink: true, title_ja: "", title_en: "",
  price: "", overseas_price: "", cost: "", quantity: "1", weight: "", images: "", hs_code: "",
  ochanoko_category: "", ochanoko_subcategory: "", existing_product: false,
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
  // 海外の価格は販売価格と同じにする（前に入れた値が残っていても使わない）
  price: number(form.price) ?? 0, overseas_price: null, cost: number(form.cost),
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
const imageLines = (value: string) => value.split("\n").map((line) => line.trim()).filter(Boolean);
const isUrl = (line: string) => /^https?:\/\//.test(line);

type Official = { title: string; code?: string; url: string; release_date: string | null; msrp: string | null; warning: string | null };
type Candidate = { title: string; url: string; thumbnail: string | null; release_date: string | null; msrp: string | null };
// 公式サイトの分け方: BOX・カートン・デッキはブースターとデッキ、ファイル・その他・スリーブ・プレイマットは「その他」
const officialCategories = (boxType: string) => (["file", "other", "sleeve", "playmat"].includes(boxType) ? "others" : "boosters,decks");

export function SpecialProducts({ kind, boxTypes = ["box", "case"], initial, words, psaReady, shopifyReady, adminReady = false }: {
  kind: "psa" | "box";
  boxTypes?: readonly BoxType[];
  initial: SpecialProduct[];
  words: Record<string, string>;
  psaReady: boolean;
  shopifyReady: boolean;
  adminReady?: boolean;
}) {
  const [products, setProducts] = useState(initial);
  const [form, setForm] = useState<Form>(emptyForm(kind, kind === "box" ? boxTypes[0] : ""));
  const [editing, setEditing] = useState<SpecialProduct | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [settings, setSettings] = useState(DEFAULT_SHOPIFY_SETTINGS);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [formMessage, setFormMessage] = useState<{ error: boolean; text: string } | null>(null);
  const [exportMessage, setExportMessage] = useState<{ error: boolean; text: string } | null>(null);
  const [label, setLabel] = useState<PsaLabel | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [official, setOfficial] = useState<Official | null>(null);
  const [officialWords, setOfficialWords] = useState("");
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const first = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSettings(loadSettings());
  }, []);

  const set = (change: Partial<Form>) => setForm((current) => ({ ...current, ...change }));


  // 型番・弾が決まったら、公式の名前を入れる。違う名前にしたいときは、そのあとで直せる
  function commitCode(value: string) {
    const isPsa = form.kind === "psa";
    const code = isPsa ? normalizeCardNumber(value) : normalizeSetCode(value);
    if (code === (isPsa ? form.card_number : form.set_code) && form.name) return;
    const names = lookupNames(form.game, form.kind, code);
    set({
      ...(isPsa ? { card_number: code } : { set_code: code }),
      ...(names ? { name: names[0], name_en: isPsa ? "" : names[1] } : {}),
    });
  }

  const isPsa = kind === "psa";
  // 未開封品は PSA と同じ形: 公式サイトのリンクか言葉で「取得」し、間違いは「間違いがあれば直す」で直す（2026-12-24 ユーザー決定）。
  // BOX・カートンは、取得した商品の弾のコード・名前で入れ替える
  const replaceNames = !isPsa && (form.box_type === "box" || form.box_type === "case");
  const [fixOpen, setFixOpen] = useState(false);
  // 自動の商品コードが作れない（弾のコードがない）未開封品は、商品コードを上に出して手で入れる
  const manualCode = !isPsa && !suggestCode(form);
  // スリーブ・プレイマット・デッキ販売は、店の続き番号（SV10-118・PM-18・deck056）の次を商品コードの欄に入れる。違えば書き換えられる。
  // 種類を変えたら、前の種類で入れた番号は消して取り直す
  const numbered = !isPsa && isNumberedType(form.box_type);
  const autoCode = useRef<{ type: string; code: string } | null>(null);
  useEffect(() => {
    const auto = autoCode.current;
    if (auto && form.code === auto.code && auto.type !== form.box_type) {
      autoCode.current = null;
      setForm((current) => (current.code === auto.code ? { ...current, code: "" } : current));
      return;
    }
    if (!numbered || form.code) return;
    let stopped = false;
    const type = form.box_type;
    fetch(`/api/special-products/next-code?type=${type}`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((result: { code?: string } | null) => {
        if (stopped || !result?.code) return;
        autoCode.current = { type, code: result.code };
        setForm((current) => (current.code || current.box_type !== type ? current : { ...current, code: result.code! }));
      })
      .catch(() => undefined);
    return () => { stopped = true; };
  }, [numbered, form.box_type, form.code]);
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
      set({ card_number: "", features: "", title_ja: "", title_en: "", ...next.found, cert_number: cert, grade: next.grade, name: names?.[0] ?? "" });
      setLabel(next);
      setManualOpen(next.notes.length > 0);
    } catch (error) {
      setFormMessage({ error: true, text: message(error) });
      setManualOpen(true);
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

  // 写真の欄: 足す（同じものは入れない）・外す・先頭にする
  const addImages = (urls: string[], front = false) => setForm((current) => {
    const lines = imageLines(current.images).filter((line) => !urls.includes(line));
    return { ...current, images: (front ? [...urls, ...lines] : [...lines, ...urls]).join("\n") };
  });
  const removeImage = (url: string) => setForm((current) => ({ ...current, images: imageLines(current.images).filter((line) => line !== url).join("\n") }));
  const firstImage = (url: string) => addImages([url], true);

  // ワンピースの未開封品: 公式サイトから名前（空のときだけ）と写真（BOX・パック）を入れる。
  // 探し方は、弾のコード（?code=）・商品ページの URL（?url=）・言葉（?q=。候補を出して選ぶ）
  async function fetchOfficial(params: Record<string, string>) {
    const response = await fetch(`/api/special-products/official?${new URLSearchParams(params)}`);
    const result = await response.json().catch(() => null);
    if (!response.ok) throw new Error(result?.error || "公式サイトで探せませんでした");
    return result;
  }

  function applyOfficial(result: Official & { name: string; urls: string[] }, code = "") {
    // 言葉・URL で取ったときも、公式サイトの【】の中から弾のコードを入れる
    const setCode = code || (result.code ? normalizeSetCode(result.code) : "");
    const names = setCode ? lookupNames(form.game, "box", setCode) : null;
    setForm((current) => replaceNames
      // 画面に名前の欄がないときは、選んだ商品の名前で入れ替える（前に選んだ商品の名前を残さない）
      ? { ...current, set_code: setCode, name: names?.[0] || result.name, name_en: names?.[1] || "" }
      : {
        ...current, ...(setCode ? { set_code: setCode } : {}),
        name: current.name || names?.[0] || result.name, name_en: current.name_en || names?.[1] || "",
      });
    addImages(result.urls, true);
    setOfficial(result);
    setCandidates(null);
  }

  async function runOfficial(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setFormMessage(null);
    try {
      await task();
    } catch (error) {
      setFormMessage({ error: true, text: message(error) });
    } finally {
      setBusy(false);
    }
  }

  const searchOfficial = () => runOfficial(async () => {
    const words = officialWords.trim();
    if (!words) return;
    setOfficial(null);
    const result = await fetchOfficial({ q: words, cat: officialCategories(form.box_type) });
    if (result.candidates?.length === 1) {
      // 1 つに決まれば、そのまま取得する
      applyOfficial(await fetchOfficial({ url: (result.candidates[0] as Candidate).url }));
    } else if (result.candidates) {
      setCandidates(result.candidates as Candidate[]);
      if (!result.candidates.length) setFormMessage({ error: true, text: "公式サイトに合う商品がありませんでした。言葉を変えるか、商品ページの URL を貼るか、写真をアップロードしてください" });
    } else applyOfficial(result);
  });

  const pickOfficial = (candidate: Candidate) => runOfficial(async () => {
    applyOfficial(await fetchOfficial({ url: candidate.url }));
  });

  async function uploadImages(files: FileList | null) {
    if (busy || !files?.length) return;
    setBusy(true);
    setFormMessage(null);
    try {
      const body = new FormData();
      for (const file of Array.from(files)) body.append("files", file);
      const response = await fetch("/api/special-products/images", { method: "POST", body });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || "写真をアップロードできませんでした");
      addImages(result.urls as string[]);
    } catch (error) {
      setFormMessage({ error: true, text: `写真: ${message(error)}` });
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  const preview = useMemo(() => {
    const parsed = specialProductSchema.safeParse(toInput(form));
    if (!parsed.success) return { ja: japaneseTitle(form), item: null, error: parsed.error.issues[0]?.message };
    const item = toShopifyItem(
      { ...parsed.data, id: "", smaregi_exported_at: null, shopify_exported_at: null, ochanoko_exported_at: null, updated_at: "" }, settings, words,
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
    if (!parsed.success) {
      if (form.kind === "box") setFixOpen(true);
      return setFormMessage({ error: true, text: parsed.error.issues[0]?.message || "入力内容を確認してください" });
    }
    setBusy(true);
    try {
      const response = await request(
        editing ? `/api/special-products/${editing.id}` : "/api/special-products", editing ? "PUT" : "POST", parsed.data,
      );
      const { product } = (await response.json()) as { product: SpecialProduct };
      setProducts((current) => editing ? current.map((row) => (row.id === product.id ? product : row)) : [product, ...current]);
      if (!editing) setSelected((current) => new Set(current).add(product.id));
      setFormMessage({ error: false, text: `${product.code} を${editing ? "直しました" : "登録しました"}。` });
      // 続けて登録しやすいように、ゲーム・言語・種類は残す（PSA のグレードは1枚ごとに PSA から入れる）
      setForm({ ...emptyForm(form.kind), game: form.game, language: form.language, box_type: form.box_type });
      setEditing(null);
      setLabel(null);
      setOfficial(null);
      setCandidates(null);
      setOfficialWords("");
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
    setForm(emptyForm(kind, kind === "box" ? boxTypes[0] : ""));
    setLabel(null);
    setOfficial(null);
    setCandidates(null);
    setOfficialWords("");
    setFormMessage(null);
  }

  const chosen = products.filter((product) => selected.has(product.id)).reverse();

  // 既存の商品につなぐ商品（まとめて取得）は、admin を通す「一括登録」だけで出す。CSV や Shopify への直接登録では二重に作ってしまう
  function blockExisting() {
    const codes = chosen.filter((product) => product.existing_product).map((product) => product.code);
    if (!codes.length) return false;
    setExportMessage({ error: true, text: `既存の商品につなぐ商品（${codes.slice(0, 5).join("・")}${codes.length > 5 ? " ほか" : ""}）は、「スマレジ・admin・Shopifyに一括登録」で出してください。選択から外すと、ほかの商品はこのボタンで出せます` });
    return true;
  }

  async function exportCsv(target: "smaregi" | "shopify" | "ochanoko") {
    if (busy || !chosen.length || blockExisting()) return;
    const column = `${target}_exported_at` as const;
    const name = { smaregi: "スマレジ", shopify: "Shopify", ochanoko: "おちゃのこ" }[target];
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
    if (target === "ochanoko") {
      const noPhoto = chosen.filter((product) => !product.images.length).length;
      notes.push(noPhoto ? `写真がない商品: ${noPhoto}件（おちゃのこの商品の画面で写真を足してください）` : "");
    }
    const shown = notes.filter(Boolean);
    if (shown.length && !confirm(`${shown.join("\n")}\n\nこのまま書き出しますか？`)) return;
    setBusy(true);
    setExportMessage(null);
    try {
      const ids = chosen.map((product) => product.id);
      let note = "";
      if (target === "smaregi") {
        const response = await request("/api/special-products/smaregi", "POST", { ids });
        saveFile(`smaregi-${kind}-${today()}.csv`, await response.arrayBuffer());
      } else if (target === "ochanoko") {
        // 写真の ZIP（画像管理に先に入れる）と商品CSV。写真の名前は同じ決まりで付くので、別々に取っても合う
        const images = await request("/api/special-products/ochanoko", "POST", { ids, part: "images" });
        if (images.status !== 204) saveFile(`ochanoko-images-${kind}-${today()}.zip`, await images.arrayBuffer());
        const failed = Number(images.headers.get("X-Failed-Images") || 0);
        const csv = await request("/api/special-products/ochanoko", "POST", { ids, part: "csv" });
        saveFile(`ochanoko-${kind}-${today()}.csv`, await csv.arrayBuffer());
        note = images.status === 204 ? "" : `写真の ZIP を先におちゃのこの画像管理に入れてから、CSV を取り込んでください。${failed ? `取れなかった写真が${failed}枚あります（ZIP の中の「取れなかった写真.txt」）。` : ""}`;
      } else saveFile(`shopify-${kind}-${today()}.csv`, buildShopifyCsv(shopify, settings));
      await sendJson("/api/special-products/exported", { ids, target });
      const now = new Date().toISOString();
      setProducts((current) => current.map((product) => (selected.has(product.id) ? { ...product, [column]: now } : product)));
      setExportMessage({ error: false, text: `${name}用に${ids.length}件を書き出しました。${note}` });
    } catch (error) {
      setExportMessage({ error: true, text: message(error) });
    } finally {
      setBusy(false);
    }
  }

  // Shopify に直接登録する（商品の CSV と税関用 CSV の代わり）。数件ずつ送る
  async function registerShopify() {
    if (busy || !chosen.length || blockExisting()) return;
    const again = chosen.filter((product) => product.shopify_exported_at).length;
    const warned = chosen.filter((product) => items.get(product.id)!.warnings.some((warning) => warning !== "写真なし")).length;
    const notes = [
      again ? `前にShopifyに出した商品: ${again}件（同じ商品コードの商品がShopifyにあれば、作らずに飛ばします）` : "",
      warned ? `確認が必要な商品: ${warned}件（一覧の「確認」の欄）` : "",
    ].filter(Boolean);
    if (!confirm(`${notes.join("\n")}${notes.length ? "\n\n" : ""}${chosen.length}件をShopifyに登録します。よろしいですか？`)) return;
    setBusy(true);
    setExportMessage(null);
    const results: { id: string; code: string; ok: boolean; message: string }[] = [];
    try {
      for (let start = 0; start < chosen.length; start += 5) {
        setExportMessage({ error: false, text: `Shopifyに登録しています（${start}/${chosen.length}件）…` });
        const response = await request("/api/special-products/shopify", "POST", {
          ids: chosen.slice(start, start + 5).map((product) => product.id), settings,
        });
        results.push(...((await response.json()) as { results: typeof results }).results);
      }
    } catch (error) {
      results.push({ id: "", code: "", ok: false, message: message(error) });
    } finally {
      const now = new Date().toISOString();
      const done = new Set(results.filter((result) => result.ok).map((result) => result.id));
      setProducts((current) => current.map((product) => (done.has(product.id) ? { ...product, shopify_exported_at: now } : product)));
      const problems = results.filter((result) => !result.ok || result.message).map((result) => `${result.code ? `${result.code}: ` : ""}${result.message}`);
      setExportMessage({
        error: results.some((result) => !result.ok),
        text: `Shopifyに${done.size}件を登録しました。${problems.length ? ` ${problems.join(" / ")}` : ""}`,
      });
      setBusy(false);
    }
  }

  // admin を通して、スマレジ・admin（在庫・原価）・Shopify に 1 回で登録する。数件ずつ送る
  async function registerAll() {
    if (busy || !chosen.length) return;
    const again = chosen.filter((product) => product.smaregi_exported_at).length;
    const linked = chosen.filter((product) => product.existing_product).length;
    const notes = [
      again ? `前にスマレジに出した商品: ${again}件（admin にもうある商品は、スマレジと admin には作らず、Shopify だけ続けます）` : "",
      linked ? `既存の商品につなぐ商品: ${linked}件（スマレジ・admin には作らず、admin の商品の在庫・価格で Shopify に出します）` : "",
      linked < chosen.length ? "在庫は、この画面の「数」を admin の店頭在庫に入れます。" : "",
    ].filter(Boolean);
    if (!confirm(`${notes.join("\n")}\n\n${chosen.length}件をスマレジ・admin・Shopifyに登録します。よろしいですか？`)) return;
    setBusy(true);
    setExportMessage(null);
    const results: { id: string; code: string; ok: boolean; smaregi: boolean; shopify: boolean; message: string }[] = [];
    try {
      for (let start = 0; start < chosen.length; start += 5) {
        setExportMessage({ error: false, text: `登録しています（${start}/${chosen.length}件）…` });
        const response = await request("/api/special-products/register-all", "POST", {
          ids: chosen.slice(start, start + 5).map((product) => product.id), settings,
        });
        results.push(...((await response.json()) as { results: typeof results }).results);
      }
    } catch (error) {
      results.push({ id: "", code: "", ok: false, smaregi: false, shopify: false, message: message(error) });
    } finally {
      const now = new Date().toISOString();
      const byId = new Map(results.map((result) => [result.id, result]));
      setProducts((current) => current.map((product) => {
        const result = byId.get(product.id);
        if (!result) return product;
        return {
          ...product,
          smaregi_exported_at: result.smaregi ? now : product.smaregi_exported_at,
          shopify_exported_at: result.shopify ? now : product.shopify_exported_at,
        };
      }));
      const okCount = results.filter((result) => result.ok).length;
      const problems = results.filter((result) => !result.ok || result.message).map((result) => `${result.code ? `${result.code}: ` : ""}${result.message}`);
      setExportMessage({
        error: results.some((result) => !result.ok),
        text: `${okCount}件をスマレジ・admin に登録しました。${problems.length ? ` ${problems.join(" / ")}` : ""}`,
      });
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

  const codeLocked = Boolean(editing?.smaregi_exported_at || editing?.shopify_exported_at || editing?.ochanoko_exported_at);
  const input = (key: keyof Form, label: string, rest: React.ComponentProps<"input"> = {}) => (
    <label>
      {label}
      <input name={key} type="text" autoComplete="off" value={String(form[key])} onChange={(event) => set({ [key]: event.target.value })} {...rest} />
    </label>
  );

  // 弾のコード・名前・英語名の欄（ワンピースの BOX・カートンでは「手で入れる」の中に置く）
  const setFields = (
    <>
      {input("set_code", "弾のコード", {
        list: "sets", placeholder: "OP-18", onBlur: (event) => commitCode(event.target.value),
      })}
      {input("name", "弾の名前（必須。コードを入れると自動）")}
      {input("name_en", "弾の英語名")}
    </>
  );

  const gameAndLanguage = (
    <>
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
    </>
  );

  return (
    <div className="shopify special">
      <section className="panel">
        <div className="panelHeader">
          <h2>{editing ? `${editing.code} を直す` : "商品登録"}{editing?.existing_product && <small className="existingTag">既存の商品につないでいます（商品コードはおちゃのこの商品のまま）</small>}</h2>
          {editing && <button type="button" className="button secondary" onClick={startNew}>直すのをやめる</button>}
        </div>
        <form className="shopifyBody" onSubmit={(event) => { event.preventDefault(); void save(); }}>
          {isPsa && (
            <>
              <div className="shopifyActions psaLookup">
                {input("cert_number", "鑑定番号（必須）", {
                  ref: first, inputMode: "numeric", placeholder: "12345678",
                  onKeyDown: (event) => { if (event.key === "Enter") { event.preventDefault(); if (psaReady && cert && !busy) void lookup(); } },
                })}
                <button type="button" className="button" disabled={busy || !psaReady || !cert} onClick={() => void lookup()}>PSAで調べる</button>
              </div>
              {!psaReady && <span className="subtitle">PSAの鍵（PSA_API_TOKEN）を設定すると使えます。</span>}
            </>
          )}
          {label && label.cert === cert && (
            <div className="specialPreview">
              <div><b>PSAのラベル</b>{label.text}</div>
              {[...label.notes, label.grade && label.grade !== form.grade ? `グレードがPSAの記録（${label.grade}）と違います` : ""].filter(Boolean)
                .map((note) => <div key={note} className="warning">確認: {note}</div>)}
            </div>
          )}
          {!isPsa && (
            // PSA の「鑑定番号 → PSAで調べる」と同じ形: 公式サイトのリンクか言葉を入れて「取得」。間違いは下の「間違いがあれば直す」で直す
            <div className="shopifyActions psaLookup officialLookupRow">
              {boxTypes.length > 1 && (
                <label>
                  種類
                  <select name="box_type" value={form.box_type} onChange={(event) => set({ box_type: event.target.value as Form["box_type"] })}>
                    {/* 「その他」はもう選べない。前に「その他」で登録した商品を直すときだけ出す */}
                    {[...boxTypes, ...(boxTypes.includes(form.box_type as BoxType) || !form.box_type ? [] : [form.box_type as BoxType])].map((value) => <option key={value} value={value}>{BOX_TYPES[value]}</option>)}
                  </select>
                </label>
              )}
              {form.game === "ワンピースカード" && (
                <>
                  <label className="officialWords">
                    公式サイトのリンクか、弾の名前・コード
                    <input
                      ref={first}
                      type="search" value={officialWords} onChange={(event) => setOfficialWords(event.target.value)}
                      placeholder={notCards(form) ? "例: スリーブ 17 / プレミアムカードコレクション" : "例: https://www.onepiece-cardgame.com/products/op18.html / 神の支配 / OP-18"}
                      onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void searchOfficial(); } }}
                    />
                  </label>
                  <button type="button" className="button" disabled={busy || !officialWords.trim()} onClick={() => void searchOfficial()}>取得</button>
                </>
              )}
            </div>
          )}
          {candidates && candidates.length > 0 && (
            <div className="officialCandidates">
              {candidates.map((candidate) => (
                <button key={candidate.url} type="button" className="officialCandidate" disabled={busy} onClick={() => void pickOfficial(candidate)}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {candidate.thumbnail ? <img src={candidate.thumbnail} alt="" /> : <span className="noThumb">写真なし</span>}
                  <span>{candidate.title}<small>{[candidate.release_date, candidate.msrp].filter(Boolean).join(" / ")}</small></span>
                </button>
              ))}
            </div>
          )}
          {official && (
            <div className="specialPreview">
              <div><b>公式サイト</b><a href={official.url} target="_blank" rel="noreferrer">{official.title}</a></div>
              <div>{[official.release_date && `発売日 ${official.release_date}`, official.msrp && `希望小売価格 ${official.msrp}`].filter(Boolean).join(" / ")}</div>
              {official.warning && <div className="warning">確認: {official.warning}</div>}
            </div>
          )}
          <div className="shopifyFields">
            {input("price", "販売価格（円、必須）", { inputMode: "numeric" })}
            {input("cost", "原価（円）", { inputMode: "numeric" })}
            {!isPsa && input("quantity", "数", { inputMode: "numeric" })}
            {/* 弾のコードがない商品（ファンフェスタセットなど）は商品コードを自動で作れないので、ここで手で入れる（2026-12-24 ユーザー決定） */}
            {manualCode && input("code", `商品コード${codeLocked ? "※書き出したので変えられません" : ""}`, { placeholder: numbered ? "次の番号を取っています…" : "例: ETC-FANFEST2026", disabled: codeLocked })}
            {manualCode && numbered && !codeLocked && <small className="wide">店の続き番号の次を入れています。おちゃのこの最新版CSVを設定で取り込んでから登録すると、番号がぶつかりません</small>}
            {!isPsa && form.box_type === "other" && input("ochanoko_category", "おちゃのこのカテゴリ（必須）", { placeholder: "例: 未開封品" })}
            {!isPsa && form.box_type === "other" && input("ochanoko_subcategory", "おちゃのこのサブカテゴリ（必須）", { placeholder: "例: その他" })}
            {notCards(form) && input("hs_code", "HSコード", { placeholder: "例: カードが入ったセット 9504.40 / スリーブ 3926.90 / プレイマット（ゴム） 4016.10", inputMode: "decimal" })}
            <label className="wide">
              写真
              <textarea name="images" placeholder={isPsa ? "psa-12345678.jpg" : "op18-box.jpg"} value={form.images} onChange={(event) => set({ images: event.target.value })} />
            </label>
            <div className="wide shopifyActions">
              <input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={(event) => void uploadImages(event.target.files)} />
              <button type="button" className="button secondary" disabled={busy} onClick={() => fileInput.current?.click()}>写真を追加（アップロード）</button>
            </div>
            {imageLines(form.images).some(isUrl) && (
              <div className="wide psaImages">
                {imageLines(form.images).filter(isUrl).map((url, index) => (
                  <figure key={url} className="imageThumb">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={`${index + 1}枚目の写真`} /></a>
                    <figcaption>
                      {index === 0 ? "代表" : <button type="button" className="linkButton" onClick={() => firstImage(url)}>代表にする</button>}
                      <button type="button" className="linkButton" onClick={() => removeImage(url)}>外す</button>
                    </figcaption>
                  </figure>
                ))}
                {imageLines(form.images).some(isPsaImage) && (
                  <span className="subtitle">PSAの写真は、鑑定番号・バーコード・QRコードが隠れているか確かめてください。ずれていたら「外す」で外して、自分で撮った写真を追加してください。</span>
                )}
              </div>
            )}
          </div>
          {!isPsa && (
            // 公式サイトから入る項目と、ふだん変えない項目。取得できなかった・違っていたときだけ開いて直す
            // （ワンピース以外のゲームは公式サイトから取れないので、開いたままにする）
            <details className="psaManual" open={fixOpen || form.game !== "ワンピースカード"} onToggle={(event) => setFixOpen(event.currentTarget.open)}>
              <summary>間違いがあれば直す{form.set_code || form.name ? `（今: ${[form.set_code, form.name, form.name_en].filter(Boolean).join(" / ")}）` : ""}</summary>
              <div className="shopifyFields">
                {gameAndLanguage}
                {setFields}
                {input("weight", `重さ（g、梱包込み。空なら${notCards(form) ? settings.wOther : settings.wBox}）`, { inputMode: "numeric" })}
                {!manualCode && input("code", `商品コード（空なら自動）${codeLocked ? "※書き出したので変えられません" : ""}`, { placeholder: suggestCode(form), disabled: codeLocked })}
                {input("title_ja", "日本語の商品名を直す（空なら自動）", { maxLength: 85, placeholder: preview.ja })}
                {input("title_en", "英語の商品名を直す（空なら自動）", { maxLength: 255 })}
              </div>
            </details>
          )}
          {isPsa && (
            // PSA から入る項目。PSA で調べられなかったとき（回数切れなど）や、違っていたときだけ開いて直す
            <details className="psaManual" open={manualOpen} onToggle={(event) => setManualOpen(event.currentTarget.open)}>
              <summary>商品名を手で直す</summary>
              <div className="shopifyFields">
                {input("title_ja", "日本語の商品名（空なら自動）", { maxLength: 85, placeholder: preview.ja })}
                {input("title_en", "英語の商品名（空なら自動）", { maxLength: 255, placeholder: form.title_en ? "" : "2026 ONE PIECE JAPANESE ... PSA 10" })}
              </div>
            </details>
          )}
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
          <datalist id="sets">{Object.entries(ONEPIECE_SETS).map(([code, [name]]) => <option key={code} value={code}>{name}</option>)}</datalist>
        </form>
      </section>

      {kind === "box" && (
        <BulkSealed
          boxTypes={boxTypes}
          onAdded={(added) => {
            setProducts((current) => [...[...added].reverse(), ...current]);
            setSelected((current) => new Set([...current, ...added.map((product) => product.id)]));
          }}
        />
      )}
      {kind === "box" && boxTypes.includes("sleeve") && (
        <BulkOthers
          onAdded={(added) => {
            // 前に入れた商品に足りないところを足したものは、同じ行を差し替える
            const ids = new Set(added.map((product) => product.id));
            setProducts((current) => [...[...added].reverse(), ...current.filter((product) => !ids.has(product.id))]);
            setSelected((current) => new Set([...current, ...ids]));
          }}
        />
      )}

      <section className="panel">
        <div className="panelHeader"><h2>出力（{products.length.toLocaleString()}件）</h2></div>
        <div className="shopifyBody">
          <div className="shopifyFields">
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
            {adminReady && (
              <button type="button" className="button" disabled={busy || !chosen.length} onClick={() => void registerAll()}>スマレジ・admin・Shopifyに一括登録</button>
            )}
            <button type="button" className="button" disabled={busy || !chosen.length} onClick={() => void exportCsv("smaregi")}>スマレジ用CSV</button>
            {shopifyReady ? (
              <button type="button" className="button" disabled={busy || !chosen.length} onClick={() => void registerShopify()}>Shopifyに登録</button>
            ) : (
              <>
                <button type="button" className="button" disabled={busy || !chosen.length} onClick={() => void exportCsv("shopify")}>Shopify用CSV</button>
                <button type="button" className="button secondary" disabled={busy || !chosen.length} onClick={exportCustoms}>Shopifyの税関用CSV</button>
              </>
            )}
            <button type="button" className="button secondary" disabled={busy || !chosen.length} onClick={() => void exportCsv("ochanoko")}>おちゃのこ用CSV</button>
          </div>
          {exportMessage && <p role="status" className={exportMessage.error ? "shopifyError" : undefined}>{exportMessage.text}</p>}
          {products.length ? (
            <div className="shopifyTable">
              <table>
                <thead><tr><th>選択</th>{isPsa ? null : <th>種類</th>}<th>商品コード</th><th>商品名</th><th>販売価格</th><th>数</th><th>書き出し</th><th>確認</th><th /></tr></thead>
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
                        {isPsa ? null : <td>{BOX_TYPES[product.box_type as BoxType] ?? ""}</td>}
                        <td>{product.code}{product.existing_product && <small className="existingTag">既存につなぐ</small>}</td>
                        <td>{japaneseTitle(product)}<small>{item.title}</small></td>
                        <td className="number">{yen(product.price)}</td>
                        <td className="number">{product.quantity}</td>
                        <td className="state">スマレジ: {state(product.smaregi_exported_at)}<br />Shopify: {state(product.shopify_exported_at)}{product.ochanoko_exported_at ? <><br />おちゃのこ: {state(product.ochanoko_exported_at)}</> : null}</td>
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
