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
  // 直すところの欄（赤い枠にする）。price・code・quantity・cost・decide
  errorField: string;
  // 既存の候補から選んだか、「新しい商品として作る」を選んだか。候補があるときは、どちらか選ぶまで入れない
  decided: boolean;
};

const GAME = "ワンピースカード" as const;
// 直すところを、何を直すかで分けて上に出す（2026-12-29「なにをなおすのかわからない」）
const FIELD_HINT: Record<string, string> = {
  price: "販売価格が空です。赤い枠に販売価格を入れてください",
  code: "商品コードを直してください",
  quantity: "数を直してください",
  cost: "原価を直してください",
  decide: "前から売っている商品の候補があります。既存の商品か「新しい商品として作る」かを選んでください",
};
const showFirstError = () => setTimeout(() => document.querySelector(".bulkSealed tr.bulkInvalidRow")?.scrollIntoView({ block: "center", behavior: "smooth" }), 0);
export const yenText = (value: number | null) => (value && value > 0 ? String(value) : "");
export const yen = (value: number | null | undefined) => (value === null || value === undefined ? "なし" : `${value.toLocaleString()}円`);
// admin から読んだ既存の商品（在庫・原価つき）。admin の値をそのまま使い、画面では変えない
export const fromAdmin = (match: ExistingBoxMatch | null): match is ExistingBoxMatch & { store_stock: number } => match?.store_stock !== undefined;
export const toNumber = (value: string) => {
  const text = value.normalize("NFKC").replace(/[,¥円\s]/g, "");
  return text === "" ? null : Number(text);
};

export async function getJson<T>(url: string): Promise<T> {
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
  const change = (index: number, patch: Partial<Row>) => setRows((current) => current.map((row, at) => (at === index ? { ...row, ...patch, error: "", errorField: "" } : row)));
  const pickExisting = (index: number, match: ExistingBoxMatch | null) => setRows((current) => current.map((row, at) => {
    if (at !== index) return row;
    return match
      ? { ...row, existing: match, code: match.code, price: yenText(match.price) || row.price, quantity: String(match.store_stock ?? 0), error: "", errorField: "", decided: true }
      : { ...row, existing: null, code: suggestCode(draft({ ...row, code: "" })), quantity: "1", error: "", errorField: "", decided: true };
  }));

  async function fetchAll() {
    if (busy) return;
    const { codes, errors } = parseSetCodeList(text);
    if (errors.length) return setStatus({ error: true, text: `読めない弾のコードがあります: ${errors.join(" ")}（OP-01 や OP-01〜OP-12 の形で入れてください）` });
    if (!codes.length) return setStatus({ error: true, text: "弾のコードを入れてください（例: OP-01〜OP-12）" });
    setBusy(true);
    setStatus(null);
    try {
      const lookup = await getJson<{ found: Record<string, Found>; source: "admin" | "ochanoko"; adminWaiting: boolean; imported: boolean }>(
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
        if (!name) note = [note, "弾の名前が分からないので、入れないようにしています（1件ずつの登録で名前を入れてください）"].filter(Boolean).join(" / ");
        const found = lookup.found[setCode] ?? { match: null, candidates: [] };
        const base = {
          setCode, name, nameEn: names?.[1] || "", images, note, candidates: found.candidates, cost: "", include: Boolean(name), error: "", errorField: "",
          decided: Boolean(found.match) || !found.candidates.length,
        };
        next.push(found.match
          ? { ...base, existing: found.match, code: found.match.code, price: yenText(found.match.price), quantity: String(found.match.store_stock ?? 0) }
          : { ...base, existing: null, code: suggestCode(draft({ setCode, name, code: "" })), price: "", quantity: "1" });
      }
      setRows(next);
      const existing = next.filter((row) => row.existing).length;
      setStatus(lookup.adminWaiting
        ? {
          error: true,
          text: `${next.length}件を取りましたが、admin がまだ古い版なので admin の商品を探せませんでした（ヒラメキが admin #89 をデプロイすると探せます）。前から admin で売っている BOX は、まだ入れないでください（二重に作らないように）。`,
        }
        : {
          error: false,
          text: `${next.length}件を取りました（${lookup.source === "admin" ? "admin" : "おちゃのこの最新版CSV"}の商品につなぐ: ${existing}件）。確かめて「一覧に入れる」を押してください。${lookup.source === "ochanoko" && !lookup.imported ? " おちゃのこの最新版CSVがまだ取り込まれていないので、既存の商品を探せませんでした。" : ""}`,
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
      setRows((current) => current.map((row) => (row.include && !row.decided ? { ...row, error: FIELD_HINT.decide, errorField: "decide" } : row)));
      showFirstError();
      return setStatus({ error: true, text: `${FIELD_HINT.decide}（${undecided.map(({ row }) => row.setCode).join("・")}）` });
    }
    const inputs = chosen.map(({ row, index }) => {
      const parsed = specialProductSchema.safeParse({
        ...draft(row), name_en: row.nameEn, title_en: "", price: toNumber(row.price) ?? 0, overseas_price: null,
        // 既存の商品は admin の在庫・原価を写すだけ（admin では変えない）
        cost: row.existing ? (row.existing.cost ?? null) : toNumber(row.cost),
        quantity: row.existing ? (row.existing.store_stock ?? 0) : toNumber(row.quantity) ?? 0, weight: null, images: row.images, hs_code: "", ochanoko_category: "", ochanoko_subcategory: "",
        existing_product: Boolean(row.existing),
      });
      return { index, parsed };
    });
    const problems = new Map<number, { message: string; field: string }>();
    for (const { index, parsed } of inputs) {
      if (parsed.success) continue;
      const issue = parsed.error.issues[0];
      const field = String(issue?.path[0] ?? "");
      problems.set(index, { message: issue?.message || "入力内容を確認してください", field: FIELD_HINT[field] ? field : "" });
    }
    if (problems.size) {
      setRows((current) => current.map((row, at) => {
        const problem = problems.get(at);
        return problem ? { ...row, error: problem.message, errorField: problem.field } : row;
      }));
      // 何を直すかごとに、弾のコードを並べて出す（例: 販売価格が空です…（18件: OP-01・OP-02 …））
      const groups = new Map<string, string[]>();
      for (const [index, problem] of problems) {
        const key = FIELD_HINT[problem.field] ?? problem.message;
        groups.set(key, [...(groups.get(key) ?? []), rows[index].setCode]);
      }
      const list = (codes: string[]) => `${codes.length}件: ${codes.slice(0, 6).join("・")}${codes.length > 6 ? " ほか" : ""}`;
      showFirstError();
      return setStatus({
        error: true,
        text: `${[...groups].map(([hint, codes]) => `${hint}（${list(codes)}）`).join(" / ")}。入れない商品は左のチェックを外してください`,
      });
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
    setRows((current) => current.flatMap((row, at) => (done.has(at) ? [] : [{ ...row, error: failed.get(at) ?? row.error, errorField: failed.has(at) ? "code" : row.errorField }])));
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
            弾のコードを並べて入れると、弾ごとに公式サイトから名前・写真を取ります。前から売っている商品（admin にある「OP01…未開封BOX」など）は、
            admin の商品コード・販売価格・在庫・原価をそのまま使って「既存」にします。既存の商品は、スマレジ・admin には作らず、admin の商品につないで Shopify に出します。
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
              <p className="bulkCounts">
                既存につなぐ: <b>{rows.filter((row) => row.existing).length}件</b>
                {" ／ "}新しい商品（スマレジ・admin にも作る）: <b>{rows.filter((row) => !row.existing && row.decided).length}件</b>
                {rows.some((row) => !row.decided) && <>{" ／ "}選んでいない: <b>{rows.filter((row) => !row.decided).length}件</b></>}
                <small>前から売っている商品が「新しい商品」になっていたら、入れずに知らせてください（二重に作らないように）。</small>
              </p>
              <div className="shopifyTable">
                <table>
                  <thead><tr><th>入れる</th><th>写真</th><th>商品名</th><th>商品コード</th><th>販売価格</th><th>数</th><th>原価</th></tr></thead>
                  <tbody>
                    {rows.map((row, index) => (
                      <tr key={row.setCode} className={row.error ? "bulkInvalidRow" : undefined}>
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
                              className={row.errorField === "decide" ? "bulkInvalid" : undefined}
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
                            : <input aria-label={`${row.setCode}の商品コード`} className={row.errorField === "code" ? "bulkInvalid" : undefined} value={row.code} onChange={(event) => change(index, { code: event.target.value })} />}
                        </td>
                        <td>
                          {fromAdmin(row.existing) && row.existing.price && row.existing.price > 0
                            ? <>{yen(row.existing.price)}<small>admin の価格</small></>
                            : (
                              <>
                                <input aria-label={`${row.setCode}の販売価格`} className={row.errorField === "price" ? "bulkInvalid" : undefined} placeholder="必須" inputMode="numeric" value={row.price} onChange={(event) => change(index, { price: event.target.value })} />
                                {fromAdmin(row.existing) && <small>admin に価格がありません</small>}
                              </>
                            )}
                        </td>
                        <td>
                          {fromAdmin(row.existing)
                            ? <>店頭 {row.existing.store_stock}・事務所 {row.existing.office_stock ?? 0}<small>admin のまま</small></>
                            : row.existing
                            ? <small>admin の在庫のまま</small>
                            : <input aria-label={`${row.setCode}の数`} className={row.errorField === "quantity" ? "bulkInvalid" : undefined} inputMode="numeric" value={row.quantity} onChange={(event) => change(index, { quantity: event.target.value })} />}
                        </td>
                        <td>
                          {fromAdmin(row.existing)
                            ? <>{yen(row.existing.cost)}<small>admin のまま</small></>
                            : row.existing
                            ? <small>admin のまま</small>
                            : <input aria-label={`${row.setCode}の原価`} className={row.errorField === "cost" ? "bulkInvalid" : undefined} inputMode="numeric" value={row.cost} onChange={(event) => change(index, { cost: event.target.value })} />}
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
