"use client";

import { useState } from "react";
import { codeAfter, SUPPLY_HS_CODES, SUPPLY_LABELS, type SupplyType } from "@/lib/official-others-types";
import { japaneseTitle, specialProductSchema, type ExistingBoxMatch, type SpecialInput, type SpecialProduct } from "@/lib/special-products";
import { fromAdmin, getJson, toNumber, yen, yenText } from "./bulk-sealed";

// 公式サイトの「その他」から、スリーブ・プレイマット・カードコレクションをまとめて入れる（2026-12-30 ユーザーの依頼）。
// 一覧から選ぶ →「取得」で絵柄ごとの行にする → 確かめて「一覧に入れる」。スマレジ・admin・Shopify にはまだ出さない。
// 店に前からある商品は admin の商品につなぎ、CardFlow にもう入っている商品は、空の項目だけ足す

type Listed = { title: string; url: string; type: SupplyType; thumbnail: string | null; release_date: string | null; msrp: string | null };
type Fetched = {
  type: SupplyType; next: string; adminWaiting: boolean;
  rows: { name: string; name_en: string; images: string[]; note: string; existing: ExistingBoxMatch | null; candidates: ExistingBoxMatch[]; registered: SpecialProduct | null }[];
};
type Row = {
  key: string; type: SupplyType; name: string; nameEn: string; images: string[]; note: string;
  existing: ExistingBoxMatch | null; candidates: ExistingBoxMatch[]; registered: SpecialProduct | null; decided: boolean;
  price: string; quantity: string; cost: string; include: boolean; error: string;
};

const GAME = "ワンピースカード" as const;
// 公式サイトの写真の一部は、ほかのサイトの画面に直接は出せないので、CardFlow が中継する
const relay = (src: string) => `/api/banners/official/image?src=${encodeURIComponent(src)}`;
const listKey = (item: Listed) => `${item.url} ${item.title}`;

/** CardFlow にもう入っている商品に、空の項目だけ足したもの */
function fillEmpty(current: SpecialProduct, input: SpecialInput): SpecialInput {
  const filled = { ...current } as SpecialInput;
  if (!current.name_en && !current.title_en) filled.name_en = input.name_en;
  if (!current.hs_code) filled.hs_code = input.hs_code;
  if (!current.images.length) filled.images = input.images;
  if (current.cost === null) filled.cost = input.cost;
  return filled;
}

export function BulkOthers({ onAdded }: { onAdded: (products: SpecialProduct[]) => void }) {
  const [open, setOpen] = useState(false);
  const [listed, setListed] = useState<Listed[]>([]);
  const [type, setType] = useState<SupplyType | "">("");
  const [words, setWords] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [rows, setRows] = useState<Row[]>([]);
  const [next, setNext] = useState<Partial<Record<SupplyType, string>>>({});
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ error: boolean; text: string } | null>(null);

  const change = (index: number, patch: Partial<Row>) => setRows((current) => current.map((row, at) => (at === index ? { ...row, ...patch, error: "" } : row)));
  const shown = listed.filter((item) => (!type || item.type === type) && words.normalize("NFKC").toLowerCase().split(/\s+/).every((word) => item.title.normalize("NFKC").toLowerCase().includes(word)));

  // 新しい商品のコードは、入れる行の順に続き番号にする
  function codes(list: Row[]) {
    const used: Partial<Record<SupplyType, number>> = {};
    return list.map((row) => {
      if (row.existing) return row.existing.code;
      if (row.registered) return row.registered.code;
      if (!row.include || !row.decided || !next[row.type]) return "";
      const at = used[row.type] ?? 0;
      used[row.type] = at + 1;
      return codeAfter(next[row.type]!, at);
    });
  }

  function toInput(row: Row, code: string) {
    return {
      kind: "box" as const, code, game: GAME, language: "ja" as const, name: row.name, name_en: row.nameEn, set_code: "", card_number: "", features: "",
      cert_number: "", grade: "", box_type: row.type, shrink: true,
      // 前から売っている商品は、店の商品名のまま使う
      title_ja: row.existing && row.existing.name.length <= 85 ? row.existing.name : "", title_en: "",
      price: toNumber(row.price) ?? 0, overseas_price: null,
      cost: row.existing ? (row.existing.cost ?? null) : toNumber(row.cost),
      quantity: row.existing ? (row.existing.store_stock ?? 0) : toNumber(row.quantity) ?? 0,
      weight: null, images: row.images, hs_code: SUPPLY_HS_CODES[row.type], ochanoko_category: "", ochanoko_subcategory: "", existing_product: Boolean(row.existing),
    };
  }

  async function openList() {
    setOpen(!open);
    if (open || listed.length || busy) return;
    setBusy(true);
    setStatus({ error: false, text: "公式サイトの一覧を読んでいます…" });
    try {
      setListed((await getJson<{ products: Listed[] }>("/api/special-products/official-others")).products);
      setStatus(null);
    } catch (error) {
      setStatus({ error: true, text: error instanceof Error ? error.message : "一覧を読めませんでした" });
    } finally {
      setBusy(false);
    }
  }

  async function fetchPicked() {
    if (busy) return;
    const chosen = listed.filter((item) => picked.has(listKey(item)));
    setBusy(true);
    const found: Row[] = [];
    const failed: string[] = [];
    const failedKeys = new Set<string>();
    const nextCodes: Partial<Record<SupplyType, string>> = {};
    let waiting = false;
    for (const [index, item] of chosen.entries()) {
      setStatus({ error: false, text: `公式サイトから取っています（${index}/${chosen.length}件）…` });
      try {
        const result = await getJson<Fetched>(`/api/special-products/official-others?${new URLSearchParams({ url: item.url, title: item.title })}`);
        nextCodes[result.type] = result.next;
        waiting ||= result.adminWaiting;
        for (const [at, row] of result.rows.entries()) {
          // 同じ名前の公式の商品が2つあるとき（リミテッドカードスリーブ）は、店の商品が重ならないようにする
          if (row.existing && found.some((other) => other.existing?.code === row.existing!.code)) continue;
          const decided = Boolean(row.existing || row.registered) || !row.candidates.length;
          found.push({
            key: `${listKey(item)} ${at}`, type: result.type, name: row.name, nameEn: row.name_en, images: row.images, note: row.note,
            existing: row.existing, candidates: row.registered ? [] : row.candidates, registered: row.registered, decided,
            price: yenText(row.existing?.price ?? row.registered?.price ?? null), quantity: row.existing ? "" : String(row.registered?.quantity ?? 1), cost: yenText(row.registered?.cost ?? null),
            // 新しい商品は、要るものだけ自分でチェックを付ける
            include: Boolean(row.existing || row.registered), error: "",
          });
        }
      } catch (error) {
        failedKeys.add(listKey(item));
        failed.push(`${item.title}（${error instanceof Error ? error.message : "取れませんでした"}）`);
      }
    }
    setRows(found);
    setNext(nextCodes);
    // 取れなかった商品だけ、選んだまま残す
    setPicked(failedKeys);
    setStatus({
      error: failed.length > 0 || waiting,
      text: [
        `${found.length}行を取りました（店の商品につなぐ: ${found.filter((row) => row.existing).length}行）。確かめて「一覧に入れる」を押してください。`,
        waiting ? "admin がまだ古い版なので、在庫と原価は読めていません（ヒラメキが admin #89 をデプロイすると読めます）。" : "",
        failed.length ? `取れなかった商品: ${failed.join(" / ")}` : "",
      ].filter(Boolean).join(" "),
    });
    setBusy(false);
  }

  async function addAll() {
    if (busy) return;
    const allCodes = codes(rows);
    const checked = rows.map((row, index) => {
      if (!row.include) return { row, data: null, error: "" };
      if (!row.decided) return { row, data: null, error: "店の商品の中から選ぶか、「新しい商品として作る」を選んでください" };
      const parsed = specialProductSchema.safeParse(toInput(row, allCodes[index]));
      return parsed.success ? { row, data: parsed.data, error: "" } : { row, data: null, error: parsed.error.issues[0]?.message || "入力内容を確認してください" };
    });
    // 先に全部を確かめる（途中で止まって一部だけ入らないように）
    const wrong = checked.filter((item) => item.error).length;
    if (wrong) {
      setRows(checked.map(({ row, error }) => ({ ...row, error })));
      setTimeout(() => document.querySelector(".bulkOthers tr.bulkInvalidRow")?.scrollIntoView({ block: "center", behavior: "smooth" }), 0);
      return setStatus({ error: true, text: `直すところがある行が${wrong}件あります（赤い行の理由を見てください）。入れない商品は左のチェックを外してください` });
    }
    const send = checked.filter((item) => item.data);
    if (!send.length) return setStatus({ error: true, text: "入れる商品にチェックを付けてください" });
    setBusy(true);
    const added: SpecialProduct[] = [];
    const failed = new Map<string, string>();
    let filled = 0;
    for (const { row, data } of send) {
      setStatus({ error: false, text: `一覧に入れています（${added.length + failed.size}/${send.length}件）…` });
      try {
        const response = await fetch(row.registered ? `/api/special-products/${row.registered.id}` : "/api/special-products", {
          method: row.registered ? "PUT" : "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify(row.registered ? fillEmpty(row.registered, data!) : data),
        });
        const result = await response.json().catch(() => null);
        if (!response.ok) throw new Error(result?.error || "保存できませんでした");
        added.push((result as { product: SpecialProduct }).product);
        if (row.registered) filled += 1;
      } catch (error) {
        failed.set(row.key, error instanceof Error ? error.message : "保存できませんでした");
      }
    }
    if (added.length) onAdded(added);
    // 入ったものは表から外す。新しい商品のコードは番号がずれるので、残りは取り直してもらう
    const done = new Set(send.filter(({ row }) => !failed.has(row.key)).map(({ row }) => row.key));
    const usedNew = send.filter(({ row }) => done.has(row.key) && !row.existing && !row.registered);
    setNext((current) => {
      const after = { ...current };
      for (const { row, data } of usedNew) after[row.type] = codeAfter(data!.code, 1);
      return after;
    });
    setRows((current) => current.filter((row) => !done.has(row.key)).map((row) => ({ ...row, error: failed.get(row.key) ?? "" })));
    setStatus({
      error: failed.size > 0,
      text: `${added.length}件を一覧に入れて選びました${filled ? `（うち${filled}件は前からある商品で、空の項目だけ足しました）` : ""}。${failed.size ? `入らなかった商品: ${failed.size}件（表の理由を見てください）。` : ""}下の「スマレジ・admin・Shopifyに一括登録」で、必要なものだけ出せます。`,
    });
    setBusy(false);
  }

  const rowCodes = codes(rows);
  const included = rows.filter((row) => row.include).length;
  return (
    <section className="panel bulkSealed bulkOthers">
      <div className="panelHeader">
        <h2>まとめて取得（公式サイトのスリーブ・プレイマット・カードコレクション）</h2>
        <button type="button" className="button secondary" onClick={() => void openList()}>{open ? "閉じる" : "開く"}</button>
      </div>
      {open && (
        <div className="shopifyBody">
          <p className="bulkHelp">
            公式サイトの商品から選んで「取得」を押すと、絵柄ごとの行になります。前から売っている商品は、店の商品コード・価格・在庫・原価をそのまま使います。
            スリーブは 10 枚売りです。ここで入れても、スマレジ・admin・Shopify にはまだ出ません。
          </p>
          <div className="shopifyFields">
            <label>
              種類
              <select value={type} onChange={(event) => setType(event.target.value as SupplyType | "")}>
                <option value="">全部</option>
                {(Object.keys(SUPPLY_LABELS) as SupplyType[]).map((value) => <option key={value} value={value}>{SUPPLY_LABELS[value]}</option>)}
              </select>
            </label>
            <label>
              名前でしぼる
              <input value={words} placeholder="例: プレミアムマット" onChange={(event) => setWords(event.target.value)} />
            </label>
          </div>
          {listed.length > 0 && (
            <div className="bulkPick">
              {shown.map((item) => (
                <label key={listKey(item)}>
                  <input
                    type="checkbox" checked={picked.has(listKey(item))} disabled={busy}
                    onChange={() => setPicked((current) => {
                      const after = new Set(current);
                      if (!after.delete(listKey(item))) after.add(listKey(item));
                      return after;
                    })}
                  />
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {item.thumbnail ? <img className="bulkThumb" src={relay(item.thumbnail)} alt="" loading="lazy" /> : <span className="bulkThumb" />}
                  <span>{item.title}<small>{[item.release_date, item.msrp].filter(Boolean).join(" ／ ")}</small></span>
                </label>
              ))}
              {!shown.length && <p className="bulkHelp">当てはまる商品がありません</p>}
            </div>
          )}
          <div className="shopifyActions">
            <button type="button" className="button secondary" disabled={busy || !shown.length} onClick={() => setPicked((current) => new Set([...current, ...shown.map(listKey)]))}>出ている{shown.length}件を選ぶ</button>
            <button type="button" className="button secondary" disabled={busy || !picked.size} onClick={() => setPicked(new Set())}>選ぶのをやめる</button>
            <button type="button" className="button" disabled={busy || !picked.size} onClick={() => void fetchPicked()}>{picked.size}件を取得</button>
            {status && <span role="status" className={status.error ? "shopifyError" : undefined}>{status.text}</span>}
          </div>
          {rows.length > 0 && (
            <>
              <p className="bulkCounts">
                店の商品につなぐ: <b>{rows.filter((row) => row.existing).length}件</b>
                {" ／ "}店にない商品: <b>{rows.filter((row) => !row.existing && !row.registered).length}件</b>
                <small>店にない商品は、要るものだけチェックを付けて、販売価格を入れてください。</small>
              </p>
              <div className="shopifyTable">
                <table>
                  <thead><tr><th>入れる</th><th>写真</th><th>商品名</th><th>商品コード</th><th>販売価格</th><th>数</th><th>原価</th></tr></thead>
                  <tbody>
                    {rows.map((row, index) => (
                      <tr key={row.key} className={row.error ? "bulkInvalidRow" : undefined}>
                        <td><input type="checkbox" aria-label={`${row.name}を入れる`} checked={row.include} onChange={() => change(index, { include: !row.include })} /></td>
                        <td>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          {row.images[0] ? <img className="bulkThumb" src={row.images[0]} alt="" /> : <small>写真なし</small>}
                        </td>
                        <td>
                          {row.existing ? row.existing.name : (
                            <>
                              <input aria-label="商品名" value={row.name} onChange={(event) => change(index, { name: event.target.value })} />
                              <small>{japaneseTitle(toInput(row, rowCodes[index]))}</small>
                            </>
                          )}
                          <input aria-label={`${row.name}の英語の名前`} placeholder="英語の名前" value={row.nameEn} onChange={(event) => change(index, { nameEn: event.target.value })} />
                          {row.registered
                            ? <small className="bulkExisting">CardFlow にもうあります（空の項目だけ足します）</small>
                            : row.existing ? <small className="bulkExisting">既存: 店の商品につなぎます</small> : null}
                          {row.candidates.length > 0 && (
                            <select
                              aria-label={`${row.name}の店の商品`} className={row.error && !row.decided ? "bulkInvalid" : undefined}
                              value={row.existing?.code ?? (row.decided ? "new" : "")}
                              onChange={(event) => {
                                const match = row.candidates.find((item) => item.code === event.target.value) ?? null;
                                change(index, { existing: match, decided: true, include: true, price: yenText(match?.price ?? null), quantity: match ? "" : "1" });
                              }}
                            >
                              {!row.decided && <option value="" disabled>店の商品と名前が合いません。選んでください</option>}
                              <option value="new">新しい商品として作る</option>
                              {row.candidates.map((item) => <option key={item.code} value={item.code}>既存: {item.code} {item.name}</option>)}
                            </select>
                          )}
                          {row.note && <small className="warning">{row.note}</small>}
                          {row.error && <small className="shopifyError">{row.error}</small>}
                        </td>
                        <td>{rowCodes[index] || <small>チェックを付けると決まります</small>}</td>
                        <td>
                          {fromAdmin(row.existing) && row.existing.price && row.existing.price > 0
                            ? <>{yen(row.existing.price)}<small>admin の価格</small></>
                            : <input aria-label={`${row.name}の販売価格`} placeholder="必須" inputMode="numeric" value={row.price} onChange={(event) => change(index, { price: event.target.value })} />}
                        </td>
                        <td>
                          {fromAdmin(row.existing) ? <>店頭 {row.existing.store_stock}・事務所 {row.existing.office_stock ?? 0}<small>admin のまま</small></>
                            : row.existing ? <small>admin の在庫のまま</small>
                              : <input aria-label={`${row.name}の数`} inputMode="numeric" value={row.quantity} onChange={(event) => change(index, { quantity: event.target.value })} />}
                        </td>
                        <td>
                          {fromAdmin(row.existing) ? <>{yen(row.existing.cost)}<small>admin のまま</small></>
                            : row.existing ? <small>admin のまま</small>
                              : <input aria-label={`${row.name}の原価`} inputMode="numeric" value={row.cost} onChange={(event) => change(index, { cost: event.target.value })} />}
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
