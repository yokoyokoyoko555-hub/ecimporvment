"use client";

import { useState } from "react";
import {
  type BoxType, japaneseTitle, lookupNames, MAX_SET_LIST, parseSetCodeList, specialProductSchema, suggestCode, type ExistingBoxMatch, type SpecialProduct,
} from "@/lib/special-products";

// 未開封品の「まとめて取得」（2026-12-29 ユーザーの依頼）。
// 弾のコードを並べて入れると、弾ごとに公式サイトから名前・写真を取り、おちゃのこの既存の商品（最新版CSV）から商品コード・価格を入れる。
// 確かめてから「一覧に入れる」で、1件ずつの「登録して次へ」と同じように保存する（スマレジ・admin・Shopify にはまだ出さない）

type Found = { match: ExistingBoxMatch | null; candidates: ExistingBoxMatch[] };
type Row = {
  setCode: string; name: string; nameEn: string; images: string[]; note: string;
  existing: ExistingBoxMatch | null; candidates: ExistingBoxMatch[];
  code: string; price: string; quantity: string; cost: string; include: boolean; error: string;
  // 既存の候補から選んだか、「新しい商品として作る」を選んだか。候補があるときは、どちらか選ぶまで入れない
  decided: boolean;
};

const GAME = "ワンピースカード" as const;
const yenText = (value: number | null) => (value && value > 0 ? String(value) : "");
const toNumber = (value: string) => {
  const text = value.normalize("NFKC").replace(/[,¥円\s]/g, "");
  return text === "" ? null : Number(text);
};

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: "no-store" });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new Error(result?.error || "取得できませんでした");
  return result as T;
}

export function BulkSealed({ boxTypes, onAdded }: { boxTypes: readonly BoxType[]; onAdded: (products: SpecialProduct[]) => void }) {
  const types = boxTypes.filter((type): type is "box" | "case" => type === "box" || type === "case");
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [type, setType] = useState<"box" | "case">(types[0] ?? "box");
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ error: boolean; text: string } | null>(null);
  if (!types.length) return null;

  const draft = (row: Pick<Row, "setCode" | "name" | "code">) => ({
    kind: "box" as const, code: row.code, game: GAME, language: "ja" as const, name: row.name, set_code: row.setCode, card_number: "", features: "",
    cert_number: "", grade: "", box_type: type, shrink: true, title_ja: "",
  });
  const change = (index: number, patch: Partial<Row>) => setRows((current) => current.map((row, at) => (at === index ? { ...row, ...patch, error: "" } : row)));
  const pickExisting = (index: number, match: ExistingBoxMatch | null) => setRows((current) => current.map((row, at) => {
    if (at !== index) return row;
    return match
      ? { ...row, existing: match, code: match.code, price: yenText(match.price) || row.price, quantity: "0", error: "", decided: true }
      : { ...row, existing: null, code: suggestCode(draft({ ...row, code: "" })), quantity: "1", error: "", decided: true };
  }));

  async function fetchAll() {
    if (busy) return;
    const { codes, errors } = parseSetCodeList(text);
    if (errors.length) return setStatus({ error: true, text: `読めない弾のコードがあります: ${errors.join(" ")}（OP-01 や OP-01〜OP-12 の形で入れてください）` });
    if (!codes.length) return setStatus({ error: true, text: "弾のコードを入れてください（例: OP-01〜OP-12）" });
    setBusy(true);
    setStatus(null);
    try {
      const lookup = await getJson<{ found: Record<string, Found>; imported: boolean }>(
        `/api/special-products/existing-boxes?${new URLSearchParams({ type, codes: codes.join(",") })}`,
      );
      const next: Row[] = [];
      for (const [index, setCode] of codes.entries()) {
        setStatus({ error: false, text: `公式サイトから取っています（${index}/${codes.length}件）…` });
        const names = lookupNames(GAME, "box", setCode);
        let images: string[] = [];
        let officialName = "";
        let note = "";
        try {
          // 公式サイトには1件ずつ聞く（写真もこのとき CardFlow に取り込む）
          const official = await getJson<{ name: string; urls: string[]; warning: string | null }>(
            `/api/special-products/official?${new URLSearchParams({ code: setCode })}`,
          );
          images = official.urls;
          officialName = official.name;
          note = official.warning ?? "";
        } catch (error) {
          note = error instanceof Error ? error.message : "公式サイトで探せませんでした";
        }
        const name = names?.[0] || officialName;
        const found = lookup.found[setCode] ?? { match: null, candidates: [] };
        const base = {
          setCode, name, nameEn: names?.[1] || "", images, note, candidates: found.candidates, cost: "", include: Boolean(name), error: "",
          decided: Boolean(found.match) || !found.candidates.length,
        };
        next.push(found.match
          ? { ...base, existing: found.match, code: found.match.code, price: yenText(found.match.price), quantity: "0" }
          : { ...base, existing: null, code: suggestCode(draft({ setCode, name, code: "" })), price: "", quantity: "1" });
      }
      setRows(next);
      const existing = next.filter((row) => row.existing).length;
      setStatus({
        error: false,
        text: `${next.length}件を取りました（既存の商品につなぐ: ${existing}件）。商品コード・価格を確かめて「一覧に入れる」を押してください。${lookup.imported ? "" : " おちゃのこの最新版CSVがまだ取り込まれていないので、既存の商品を探せませんでした（設定で取り込めます）。"}`,
      });
    } catch (error) {
      setStatus({ error: true, text: error instanceof Error ? error.message : "取得できませんでした" });
    } finally {
      setBusy(false);
    }
  }

  async function addAll() {
    if (busy) return;
    const chosen = rows.map((row, index) => ({ row, index })).filter(({ row }) => row.include);
    if (!chosen.length) return setStatus({ error: true, text: "入れる商品にチェックを付けてください" });
    // 先に全部を確かめる（途中で止まって一部だけ入らないように）
    const undecided = chosen.filter(({ row }) => !row.decided);
    if (undecided.length) {
      setRows((current) => current.map((row) => (row.include && !row.decided ? { ...row, error: "前から売っている商品の候補があります。既存の商品か「新しい商品として作る」かを選んでください" } : row)));
      return setStatus({ error: true, text: `既存の商品か新しい商品かを選んでください（${undecided.map(({ row }) => row.setCode).join("・")}）` });
    }
    const inputs = chosen.map(({ row, index }) => {
      const parsed = specialProductSchema.safeParse({
        ...draft(row), name_en: row.nameEn, title_en: "", price: toNumber(row.price) ?? 0, overseas_price: null, cost: row.existing ? null : toNumber(row.cost),
        quantity: toNumber(row.quantity) ?? 0, weight: null, images: row.images, hs_code: "", ochanoko_category: "", ochanoko_subcategory: "",
        existing_product: Boolean(row.existing),
      });
      return { index, parsed };
    });
    const invalid = inputs.filter(({ parsed }) => !parsed.success);
    if (invalid.length) {
      setRows((current) => current.map((row, at) => {
        const found = invalid.find(({ index }) => index === at);
        return found && !found.parsed.success ? { ...row, error: found.parsed.error.issues[0]?.message || "入力内容を確認してください" } : row;
      }));
      return setStatus({ error: true, text: `直すところがあります（${invalid.length}件）` });
    }
    setBusy(true);
    const added: SpecialProduct[] = [];
    const failed = new Map<number, string>();
    for (const { index, parsed } of inputs) {
      setStatus({ error: false, text: `一覧に入れています（${added.length + failed.size}/${inputs.length}件）…` });
      try {
        const response = await fetch("/api/special-products", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(parsed.data),
        });
        const result = await response.json().catch(() => null);
        if (!response.ok) throw new Error(result?.error || "保存できませんでした");
        added.push((result as { product: SpecialProduct }).product);
      } catch (error) {
        failed.set(index, error instanceof Error ? error.message : "保存できませんでした");
      }
    }
    if (added.length) onAdded(added);
    // 入ったものは表から外し、入らなかったものは理由を付けて残す
    const done = new Set(inputs.map(({ index }) => index).filter((index) => !failed.has(index)));
    setRows((current) => current.flatMap((row, at) => (done.has(at) ? [] : [{ ...row, error: failed.get(at) ?? row.error }])));
    setStatus({
      error: failed.size > 0,
      text: `${added.length}件を一覧に入れて選びました。${failed.size ? ` 入らなかった商品: ${failed.size}件（表の理由を見てください）。` : ""}下の「スマレジ・admin・Shopifyに一括登録」で出せます。`,
    });
    setBusy(false);
  }

  const included = rows.filter((row) => row.include).length;
  return (
    <section className="panel bulkSealed">
      <div className="panelHeader">
        <h2>まとめて取得（ワンピースの BOX・カートン）</h2>
        <button type="button" className="button secondary" onClick={() => setOpen(!open)}>{open ? "閉じる" : "開く"}</button>
      </div>
      {open && (
        <div className="shopifyBody">
          <p className="bulkHelp">
            弾のコードを並べて入れると、弾ごとに公式サイトから名前・写真を取ります。前から売っている商品（おちゃのこの最新版CSVにある「OP01…未開封BOX」など）は、
            その商品コード・価格を入れて「既存」にします。既存の商品は、スマレジ・admin には作らず、admin の商品につないで Shopify に出します（在庫・価格は admin のもの）。
          </p>
          <div className="shopifyFields">
            <label className="wide">
              弾のコード（{MAX_SET_LIST}個まで）
              <textarea rows={2} value={text} placeholder="OP-01〜OP-12, EB-01, PRB-01" onChange={(event) => setText(event.target.value)} />
            </label>
            {types.length > 1 && (
              <label>
                種類
                <select value={type} onChange={(event) => { setType(event.target.value as "box" | "case"); setRows([]); }}>
                  {types.map((value) => <option key={value} value={value}>{value === "box" ? "BOX" : "カートン"}</option>)}
                </select>
              </label>
            )}
          </div>
          <div className="shopifyActions">
            <button type="button" className="button" disabled={busy || !text.trim()} onClick={() => void fetchAll()}>まとめて取得</button>
            {status && <span role="status" className={status.error ? "shopifyError" : undefined}>{status.text}</span>}
          </div>
          {rows.length > 0 && (
            <>
              <div className="shopifyTable">
                <table>
                  <thead><tr><th>入れる</th><th>写真</th><th>商品名</th><th>商品コード</th><th>販売価格</th><th>数</th><th>原価</th></tr></thead>
                  <tbody>
                    {rows.map((row, index) => (
                      <tr key={row.setCode}>
                        <td><input type="checkbox" aria-label={`${row.setCode}を入れる`} checked={row.include} onChange={() => change(index, { include: !row.include })} /></td>
                        <td>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          {row.images[0] ? <img className="bulkThumb" src={row.images[0]} alt="" /> : <small>写真なし</small>}
                        </td>
                        <td>
                          {japaneseTitle(draft(row))}
                          {row.existing
                            ? <small className="bulkExisting">既存: {row.existing.name}</small>
                            : row.decided ? <small>新しい商品（スマレジ・admin にも作ります）</small> : null}
                          {(row.candidates.length > 0 || row.existing) && (
                            <select
                              aria-label={`${row.setCode}の既存の商品`}
                              value={row.existing?.code ?? (row.decided ? "new" : "")}
                              onChange={(event) => pickExisting(index, [...row.candidates, ...(row.existing ? [row.existing] : [])].find((item) => item.code === event.target.value) ?? null)}
                            >
                              {!row.decided && <option value="" disabled>前から売っている商品の候補があります。選んでください</option>}
                              <option value="new">新しい商品として作る</option>
                              {[...(row.existing && !row.candidates.some((item) => item.code === row.existing!.code) ? [row.existing] : []), ...row.candidates].map((item) => (
                                <option key={item.code} value={item.code}>既存: {item.code} {item.name}</option>
                              ))}
                            </select>
                          )}
                          {row.note && <small className="warning">{row.note}</small>}
                          {row.error && <small className="shopifyError">{row.error}</small>}
                        </td>
                        <td>
                          {row.existing
                            ? row.code
                            : <input aria-label={`${row.setCode}の商品コード`} value={row.code} onChange={(event) => change(index, { code: event.target.value })} />}
                        </td>
                        <td><input aria-label={`${row.setCode}の販売価格`} inputMode="numeric" value={row.price} onChange={(event) => change(index, { price: event.target.value })} /></td>
                        <td>
                          {row.existing
                            ? <small>admin の在庫のまま</small>
                            : <input aria-label={`${row.setCode}の数`} inputMode="numeric" value={row.quantity} onChange={(event) => change(index, { quantity: event.target.value })} />}
                        </td>
                        <td>
                          {row.existing
                            ? <small>admin のまま</small>
                            : <input aria-label={`${row.setCode}の原価`} inputMode="numeric" value={row.cost} onChange={(event) => change(index, { cost: event.target.value })} />}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="shopifyActions">
                <button type="button" className="button" disabled={busy || !included} onClick={() => void addAll()}>{included}件を一覧に入れる</button>
                <button type="button" className="button secondary" disabled={busy} onClick={() => setRows([])}>やめる</button>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
