"use client";

import { useMemo, useState } from "react";
import { groupCollections } from "@/lib/collection-groups";

type Row = { key: string; type: string; collection: string; title: string; limit: number; disabled: boolean };
type Collection = { handle: string; title: string; count: number };

const TYPE_LABEL: Record<string, string> = { "binks-news": "お知らせ（News）", "binks-products": "商品の段" };
const NEW_ROW_PREFIX = "new:"; // lib/shopify-theme-home.ts と同じ
const MAX_ROWS = 25;
const same = (a: Row[], b: Row[]) =>
  a.length === b.length && a.every((row, i) => row.key === b[i].key && row.collection === b[i].collection && row.disabled === b[i].disabled);

/** Shopify のトップページの商品の段: 出す一覧（コレクション）の入れ替え・段の並べ替え・出す／隠す・商品の段を足す／消す */
export function ShopifyHomeRows({ ready }: { ready: boolean }) {
  const [saved, setSaved] = useState<Row[] | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  // 消す段（保存するまで店には出ない）
  const [removed, setRemoved] = useState<string[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const byHandle = useMemo(() => new Map(collections.map((collection) => [collection.handle, collection])), [collections]);
  const groups = useMemo(() => groupCollections(collections), [collections]);
  const dirty = !!saved && !!rows && !same(saved, rows);

  function take(body: { rows: Row[]; collections: Collection[] }) {
    setSaved(body.rows);
    setRows(body.rows);
    setRemoved([]);
    setCollections(body.collections);
  }

  async function load() {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/shopify/home-rows");
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || `読めませんでした（HTTP ${response.status}）`);
      take(body);
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "読めませんでした", error: true });
    } finally {
      setBusy(false);
    }
  }

  function change(index: number, patch: Partial<Row>) {
    setRows((current) => current && current.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  function move(index: number, step: -1 | 1) {
    setRows((current) => {
      if (!current) return current;
      const to = index + step;
      if (to < 0 || to >= current.length) return current;
      const next = current.slice();
      [next[index], next[to]] = [next[to], next[index]];
      return next;
    });
  }

  function add() {
    setRows((current) => current && current.length < MAX_ROWS
      ? [...current, { key: `${NEW_ROW_PREFIX}${Date.now()}`, type: "binks-products", collection: "", title: "", limit: 12, disabled: false }]
      : current);
  }

  function remove(index: number) {
    if (!rows) return;
    const row = rows[index];
    if (!row.key.startsWith(NEW_ROW_PREFIX)) setRemoved((current) => [...current, row.key]);
    setRows(rows.filter((_, i) => i !== index));
  }

  const unpicked = rows?.some((row) => row.key.startsWith(NEW_ROW_PREFIX) && !row.collection) ?? false;

  async function save() {
    if (!rows || !dirty || busy || unpicked) return;
    const adding = rows.filter((row) => row.key.startsWith(NEW_ROW_PREFIX)).length;
    const what = [adding && `${adding}段を足し`, removed.length && `${removed.length}段を消し`].filter(Boolean).join("、");
    if (!confirm(`Shopify のトップページの商品の段を、この内容にします${what ? `（${what}ます）` : ""}。店にすぐ出ます。よろしいですか？`)) return;
    setBusy(true);
    setMessage({ text: "保存しています…" });
    try {
      const response = await fetch("/api/shopify/home-rows", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows: rows.map(({ key, collection, disabled }) => ({ key, collection, disabled })), removed }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || `保存できませんでした（HTTP ${response.status}）`);
      take(body);
      setMessage({ text: "保存しました。店のトップページを開き直すと見られます。" });
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "保存できませんでした", error: true });
    } finally {
      setBusy(false);
    }
  }

  if (!ready) return null;
  return (
    <section className="panel bannerHome">
      <div className="bannerSlidesHead">
        <div>
          <h2>Shopify のトップページの商品の段</h2>
          <p className="subtitle">段ごとに出す一覧の入れ替え（新しい弾が出たら OP-18 → OP-19 など）、↑↓ で段の並べ替え、出す／隠す、「＋ 段を足す」「消す」で商品の段の追加・削除ができます。</p>
        </div>
        <button type="button" className="button secondary" disabled={busy} onClick={() => void load()}>{rows ? "読み直す" : "今の段を読む"}</button>
      </div>
      {rows && (
        <>
          <ol className="bannerHomeList">
            {rows.map((row, index) => {
              const picked = byHandle.get(row.collection);
              const isNew = row.key.startsWith(NEW_ROW_PREFIX);
              const changed = !isNew && saved?.find((s) => s.key === row.key)?.collection !== row.collection;
              return (
                <li key={row.key} className={row.disabled ? "bannerHomeRow off" : "bannerHomeRow"}>
                  <span className="bannerSlideMove">
                    <button type="button" aria-label="上へ" disabled={busy || index === 0} onClick={() => move(index, -1)}>↑</button>
                    <button type="button" aria-label="下へ" disabled={busy || index === rows.length - 1} onClick={() => move(index, 1)}>↓</button>
                  </span>
                  <span className="bannerHomeNo">{index + 1}</span>
                  <span className="bannerHomeMain">
                    {row.type === "binks-products" ? (
                      <select value={row.collection} disabled={busy} onChange={(event) => change(index, { collection: event.target.value })} aria-label={`${index + 1}段目に出す一覧`}>
                        {!picked && <option value={row.collection}>{row.collection ? `店にない一覧（${row.collection}）` : isNew ? "（出す一覧を選んでください）" : "（一覧なし）"}</option>}
                        {groups.map((group) => (
                          <optgroup key={group.label} label={group.label}>
                            {group.items.map((collection) => (
                              <option key={collection.handle} value={collection.handle}>{collection.label}</option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    ) : (
                      <b>{TYPE_LABEL[row.type] ?? row.type}</b>
                    )}
                    <small>
                      {row.type === "binks-products" && (row.title && !changed ? `見出し「${row.title}」・` : "")}
                      {row.type === "binks-products" && picked && picked.count === 0 ? "商品がないので店には出ません・" : ""}
                      {isNew ? "新しく足す段" : changed ? "一覧を入れ替えます" : row.type === "binks-products" ? `最大 ${row.limit || 12} 件` : ""}
                    </small>
                  </span>
                  <label className="bannerHomeShow">
                    <input type="checkbox" checked={!row.disabled} disabled={busy} onChange={(event) => change(index, { disabled: !event.target.checked })} />
                    出す
                  </label>
                  {row.type === "binks-products" ? (
                    <button type="button" className="bannerHomeRemove" disabled={busy} onClick={() => remove(index)} aria-label={`${index + 1}段目を消す`}>消す</button>
                  ) : <span />}
                </li>
              );
            })}
          </ol>
          <div>
            <button type="button" className="button secondary" disabled={busy || rows.length >= MAX_ROWS} onClick={add}>＋ 段を足す</button>
            {rows.length >= MAX_ROWS && <span className="subtitle">　段は {MAX_ROWS} 段までです</span>}
          </div>
          {dirty && (
            <div className="bannerSlideOrder">
              <span>変えました。まだ店には出ていません。</span>
              <button type="button" className="button" disabled={busy || unpicked} title={unpicked ? "足した段に出す一覧を選んでください" : undefined} onClick={() => void save()}>{busy ? "保存しています…" : "この内容で保存"}</button>
              <button type="button" className="button secondary" disabled={busy} onClick={() => { setRows(saved); setRemoved([]); }}>元に戻す</button>
              {unpicked && <span>足した段に出す一覧を選んでください。</span>}
            </div>
          )}
        </>
      )}
      {message && <p className={message.error ? "bannerError" : "subtitle"}>{message.text}</p>}
    </section>
  );
}
