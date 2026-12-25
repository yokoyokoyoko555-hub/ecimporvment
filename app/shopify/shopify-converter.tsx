"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { sendJson } from "@/lib/post-json";
import { loadSettings, saveFile, STORAGE_KEY } from "./browser";
import {
  buildCustomsCsv,
  buildShopifyCsv,
  buildTranslationCsv,
  changeEdit,
  convertToShopify,
  registerSettings,
  decodeCsv,
  DEFAULT_SHOPIFY_SETTINGS,
  hasJapanese,
  KINDS,
  missingWords,
  normalizeHsCode,
  normalizeWord,
  parseTranslationCsv,
  readOchanokoRows,
  type Edit,
  type Kind,
  type OchanokoRow,
  type ShopifyItem,
  type ShopifySettings,
} from "@/lib/shopify-csv";

const PER_PAGE = 100;

type Key = keyof ShopifySettings;
type Field = [Key, string, "number" | "text" | "check" | Record<string, string>];
const FIELDS: [string, Field[]][] = [
  ["ゲーム", [
    ["game", "カテゴリにゲーム名がない商品のゲーム", "text"],
  ]],
  ["書き出さない商品", [
    ["skipZero", "海外に出す在庫がない", "check"],
    ["skipHidden", "おちゃのこで非公開・準備中", "check"],
    ["skipDamaged", "傷あり", "check"],
  ]],
  ["重さ（g、梱包材込み。おちゃのこの重さが空か1のときに使う）", [
    ["wSingle", "シングル", "number"],
    ["wBox", "BOX", "number"],
    ["wPsa", "PSA", "number"],
    ["wOther", "その他", "number"],
  ]],
  ["状態の英語表記（シングル）", [
    ["condA", "A", "text"],
    ["condAm", "A-", "text"],
  ]],
  ["税関（カード・BOX・PSA）", [
    ["hsCode", "HSコード（6桁以上。例: 1234.56）", "text"],
    ["origin", "日本語版の原産国（2文字の国コード）", "text"],
  ]],
  ["Shopify", [
    ["status", "取り込んだときの状態", { draft: "下書き（おすすめ）", active: "すぐ公開" }],
    ["vendor", "販売元の名前", "text"],
  ]],
];

const errorText = (error: unknown) => (error instanceof Error ? error.message : "処理に失敗しました");

/** 入力中は自由に打てて、確定（フォーカスを外す・Enter）したときだけ値を渡す入力欄 */
function CommitInput({ value, onCommit, ...rest }: {
  value: string;
  onCommit: (value: string) => boolean | void;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "onBlur">) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      {...rest}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onKeyDown={(event) => event.key === "Enter" && !event.nativeEvent.isComposing && event.currentTarget.blur()}
      onBlur={() => {
        if (draft !== value && onCommit(draft) === false) setDraft(value);
      }}
    />
  );
}

export function ShopifyConverter({ initialWords, initialEdits, shopifyReady = false }: {
  shopifyReady?: boolean;
  initialWords: Record<string, string>;
  initialEdits: Record<string, Edit>;
}) {
  const [settings, setSettings] = useState<ShopifySettings>(DEFAULT_SHOPIFY_SETTINGS);
  const [words, setWords] = useState(initialWords);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [rows, setRows] = useState<OchanokoRow[]>([]);
  const [edits, setEdits] = useState(initialEdits);
  const [editError, setEditError] = useState("");
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const [loaded, setLoaded] = useState<{ error: boolean; text: string } | null>(null);
  const [dictMessage, setDictMessage] = useState<{ error: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState("");
  const [search, setSearch] = useState("");
  const [kindFilter, setKindFilter] = useState("");
  const [stateFilter, setStateFilter] = useState("");
  const [page, setPage] = useState(0);

  useEffect(() => setSettings(loadSettings()), []);

  function changeSettings(change: Partial<ShopifySettings>) {
    const next = { ...settings, ...change };
    setSettings(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // 保存できなくても変換はできる
    }
  }

  function commitNumber(key: Key, text: string) {
    const value = Number(text);
    if (text.trim() === "" || !(value >= 0) || ((key === "rate" || key === "rounding") && value === 0)) return false;
    changeSettings({ [key]: value });
  }

  function commitText(key: Key, text: string) {
    const value = text.trim();
    if (key === "hsCode") {
      const hsCode = normalizeHsCode(value);
      if (hsCode === null) return false;
      changeSettings({ hsCode });
    } else if (key === "origin") {
      if (!/^([a-z]{2})?$/i.test(value)) return false;
      changeSettings({ origin: value.toUpperCase() });
    } else changeSettings({ [key]: value });
  }


  const items = useMemo(() => convertToShopify(rows, settings, words, edits), [rows, settings, words, edits]);
  const missing = useMemo(() => missingWords(items), [items]);
  const included = items.filter((item) => item.include);
  // 「Shopifyに登録」は admin の自動作成と同じ決まり（0円・在庫0も作る。在庫 0 で作り、価格と在庫は admin が入れる）
  const registerItems = useMemo(
    () => convertToShopify(rows, registerSettings(settings), words, edits).filter((item) => item.include),
    [rows, settings, words, edits],
  );
  const visible = useMemo(() => {
    const query = normalizeWord(search).toLowerCase();
    return items.filter(
      (item) =>
        (!query || normalizeWord(`${item.ja} ${item.title} ${item.code}`).toLowerCase().includes(query)) &&
        (!kindFilter || item.kind === kindFilter) &&
        (!stateFilter ||
          (stateFilter === "on" ? item.include : stateFilter === "off" ? !item.include : item.include && item.warnings.length > 0)),
    );
  }, [items, search, kindFilter, stateFilter]);
  const pages = Math.max(1, Math.ceil(visible.length / PER_PAGE));
  const currentPage = Math.min(page, pages - 1);

  // 直したらすぐ保存する。続けて直しても順番どおりに残るよう、1つずつ送る
  function edit(item: ShopifyItem, change: Parameters<typeof changeEdit>[1]) {
    const next = changeEdit(item, change);
    setEdits((current) => ({ ...current, [item.key]: next }));
    saveQueue.current = saveQueue.current.then(async () => {
      try {
        await sendJson("/api/shopify-product-edits", {
          key: item.key, ja: next.ja, title: next.title, kind: next.kind, include: next.include, confirmed: next.confirmed,
        });
        setEditError("");
      } catch (error) {
        setEditError(`「${item.ja}」の手直しを保存できませんでした。画面を閉じると消えます（${errorText(error)}）`);
      }
    });
  }

  const editVisible = (include: boolean) =>
    setEdits((current) => {
      const next = { ...current };
      for (const item of visible) if (item.canInclude) next[item.key] = { ...next[item.key], pick: include };
      return next;
    });

  async function loadFiles(files: File[]) {
    if (!files.length) return;
    setLoaded({ error: false, text: "読み込んでいます…" });
    try {
      const next: OchanokoRow[] = [];
      for (const file of files) {
        try {
          for (const row of readOchanokoRows(decodeCsv(new Uint8Array(await file.arrayBuffer())))) next.push(row);
        } catch (error) {
          throw new Error(`${file.name}: ${errorText(error)}`);
        }
      }
      if (!next.length) throw new Error("商品が1件もありません");
      setRows(next);
      setEdits((current) =>
        Object.fromEntries(Object.entries(current).map(([key, value]) => [key, { ...value, pick: undefined }])),
      );
      setPage(0);
      setResult("");
      setLoaded({
        error: false,
        text: `${files.map((file) => file.name).join("、")} から ${next.length.toLocaleString()}商品を読み込みました。`,
      });
    } catch (error) {
      setLoaded({ error: true, text: errorText(error) });
    }
  }

  async function saveWords(next: Record<string, string>) {
    const count = Object.keys(next).length;
    if (!count || saving) return;
    setSaving(true);
    setDictMessage(null);
    try {
      const response = await fetch("/api/shopify-translations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ words: next }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.error || "訳を保存できませんでした");
      }
      setWords((current) => ({ ...current, ...next }));
      setDrafts({});
      setDictMessage({ error: false, text: `${count.toLocaleString()}語を保存しました。` });
    } catch (error) {
      setDictMessage({ error: true, text: errorText(error) });
    } finally {
      setSaving(false);
    }
  }

  async function importWords(file: File | undefined) {
    if (!file) return;
    try {
      const next = parseTranslationCsv(decodeCsv(new Uint8Array(await file.arrayBuffer())));
      if (!Object.keys(next).length) throw new Error("英語が入っている行がありません");
      await saveWords(next);
    } catch (error) {
      setDictMessage({ error: true, text: errorText(error) });
    }
  }

  function download() {
    const japanese = included.filter((item) => hasJapanese(item.title)).length;
    const empty = included.filter((item) => item.qty <= 0).length;
    const notes = [
      japanese ? `商品名に日本語が残っている商品: ${japanese}件` : "",
      empty ? `在庫が0の商品: ${empty}件` : "",
    ].filter(Boolean);
    if (notes.length && !confirm(`${notes.join("\n")}\n\nこのまま書き出しますか？`)) return;
    const day = new Date().toLocaleDateString("sv-SE").replace(/-/g, "");
    saveFile(`shopify-products-${day}.csv`, buildShopifyCsv(items, settings));
    setResult(`${included.length.toLocaleString()}商品を書き出しました。`);
  }

  const [registering, setRegistering] = useState(false);

  // Shopify に直接登録する（CSV の代わり）。書き出す商品を数件ずつ送る。同じ SKU の商品がもうあれば作らない
  async function registerShopify() {
    if (registering || !registerItems.length) return;
    const japanese = registerItems.filter((item) => hasJapanese(item.title)).length;
    const warned = registerItems.filter((item) => item.warnings.length).length;
    const notes = [
      japanese ? `商品名に日本語が残っている商品: ${japanese}件` : "",
      warned ? `確認が必要な商品: ${warned}件` : "",
    ].filter(Boolean);
    if (!confirm(`${notes.join("\n")}${notes.length ? "\n\n" : ""}${registerItems.length.toLocaleString()}商品をShopifyに登録します（Shopifyにもうある商品は飛ばします。0円・在庫0の商品も、在庫0で作ります）。よろしいですか？`)) return;
    setRegistering(true);
    const results: { code: string; ok: boolean; result?: string; message: string }[] = [];
    try {
      for (let start = 0; start < registerItems.length; start += 5) {
        setResult(`Shopifyに登録しています（${start}/${registerItems.length}件）…`);
        const response = await fetch("/api/shopify/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            settings,
            items: registerItems.slice(start, start + 5).map(({ code, handle, title, description, kind, tags, images, price, weight, qty, language }) =>
              ({ code, handle, title, description, kind, tags, images, price, weight, qty, language })),
          }),
        });
        const data = await response.json().catch(() => null);
        if (!response.ok) throw new Error(data?.error || "Shopifyに登録できませんでした");
        results.push(...(data as { results: typeof results }).results);
      }
    } catch (error) {
      results.push({ code: "", ok: false, message: errorText(error) });
    } finally {
      const created = results.filter((item) => item.ok && item.result === "created").length;
      const skipped = results.filter((item) => item.ok && item.result === "exists").length;
      const problems = results.filter((item) => !item.ok || (item.message && item.result !== "exists"))
        .map((item) => `${item.code ? `${item.code}: ` : ""}${item.message}`);
      setResult(
        `Shopifyに${created}件を登録しました。${skipped ? `もうあった${skipped}件は飛ばしました。` : ""}` +
        `admin の「Shopify 連携」のボタンを押すと、価格と在庫が admin の数になります。${problems.length ? ` ${problems.slice(0, 20).join(" / ")}` : ""}`,
      );
      setRegistering(false);
    }
  }

  function downloadCustoms() {
    const { csv, missing: blank, count } = buildCustomsCsv(items, settings);
    if (!count) return setResult("HSコードも原産国も決まっていないので、書き出す商品がありません。");
    const notes = [
      blank.hsCode ? `HSコードが空の商品: ${blank.hsCode}件` : "",
      blank.origin ? `原産国が空の商品（日本語版以外など）: ${blank.origin}件` : "",
    ].filter(Boolean);
    if (notes.length && !confirm(`${notes.join("\n")}\n\n空のところは、Shopify の商品の画面で入れてください。\nこのまま書き出しますか？`)) return;
    const day = new Date().toLocaleDateString("sv-SE").replace(/-/g, "");
    saveFile(`shopify-customs-${day}.csv`, csv);
    setResult(`税関用に${count.toLocaleString()}商品を書き出しました。`);
  }

  const filledDrafts = Object.fromEntries(
    Object.entries(drafts).map(([ja, en]) => [ja, en.trim()]).filter(([, en]) => en),
  );

  return (
    <div className="shopify">
      <section className="panel">
        <div className="panelHeader"><h2>1. おちゃのこの商品CSVを選ぶ</h2></div>
        <div className="shopifyBody">
          <label
            className="shopifyDrop"
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              void loadFiles([...event.dataTransfer.files]);
            }}
          >
            ここにCSVを置くか、ファイルを選んでください（複数可）
            <input
              type="file"
              accept=".csv,text/csv"
              multiple
              onChange={(event) => {
                void loadFiles([...(event.target.files || [])]);
                event.target.value = "";
              }}
            />
          </label>
          {loaded && <p role="status" className={loaded.error ? "shopifyError" : undefined}>{loaded.text}</p>}
          <p className="subtitle">商品CSVはこのパソコンの中だけで処理します（手直し・確認済みにした商品だけ、商品名と手直しを保存します）。おちゃのこや登録済みの商品は変わりません。</p>
        </div>
      </section>

      <section className="panel">
        <div className="panelHeader">
          <h2>2. 変換の設定</h2>
          <button type="button" className="button secondary" onClick={() => changeSettings(DEFAULT_SHOPIFY_SETTINGS)}>初期値に戻す</button>
        </div>
        <div className="shopifyBody">
          {FIELDS.map(([legend, fields]) => (
            <fieldset key={legend}>
              <legend>{legend}</legend>
              <div className="shopifyFields">
                {fields.map(([key, label, type]) =>
                  type === "check" ? (
                    <label key={key} className="shopifyCheck">
                      <input type="checkbox" checked={Boolean(settings[key])} onChange={(event) => changeSettings({ [key]: event.target.checked })} />
                      {label}
                    </label>
                  ) : (
                    <label key={key}>
                      {label}
                      {typeof type === "object" ? (
                        <select
                          name={key}
                          value={String(settings[key])}
                          onChange={(event) => changeSettings({ [key]: event.target.value })}
                        >
                          {Object.entries(type).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                        </select>
                      ) : (
                        <CommitInput
                          name={key}
                          type={type}
                          min={type === "number" ? 0 : undefined}
                          step="any"
                          value={String(settings[key])}
                          onCommit={(value) => type === "number" ? commitNumber(key, value) : commitText(key, value)}
                        />
                      )}
                    </label>
                  ),
                )}
              </div>
            </fieldset>
          ))}
          <p className="subtitle">価格は国内と同じ（日本円）、在庫は在庫管理（admin）から自動で連携するので、ここでは決めません。</p>
        </div>
      </section>

      {rows.length > 0 && (
        <>
          <section className="panel">
            <div className="panelHeader"><h2>3. 英語にできなかった言葉（{missing.length.toLocaleString()}語）</h2></div>
            <div className="shopifyBody">
              <p className="subtitle">英語を入れて保存すると、同じ言葉を使う商品すべてに反映されます。保存した訳は全員で共有します。</p>
              {missing.length > 0 && (
                <div className="shopifyWords">
                  {missing.slice(0, 200).map(([word, count]) => (
                    <label key={word}>
                      <span>{word}（{count}商品）</span>
                      <input
                        type="text"
                        maxLength={200}
                        placeholder="英語"
                        value={drafts[word] || ""}
                        onChange={(event) => setDrafts((current) => ({ ...current, [word]: event.target.value }))}
                      />
                    </label>
                  ))}
                </div>
              )}
              {missing.length > 200 && <p className="subtitle">多い順に200語を表示しています。残りはCSVでまとめて登録できます。</p>}
              <div className="shopifyActions">
                <button type="button" className="button" disabled={saving || !Object.keys(filledDrafts).length} onClick={() => void saveWords(filledDrafts)}>
                  {saving ? "保存中…" : "訳を保存"}
                </button>
                <button type="button" className="button secondary" onClick={() => saveFile("翻訳辞書.csv", buildTranslationCsv(words, missing.map(([word]) => word)))}>
                  辞書をCSVで保存（未翻訳も含む）
                </button>
                <label className="button secondary shopifyFileButton">
                  辞書CSVを読み込む
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    disabled={saving}
                    onChange={(event) => {
                      void importWords(event.target.files?.[0]);
                      event.target.value = "";
                    }}
                  />
                </label>
              </div>
              {dictMessage && <p role="status" className={dictMessage.error ? "shopifyError" : undefined}>{dictMessage.text}</p>}
            </div>
          </section>

          <section className="panel">
            <div className="panelHeader"><h2>4. 確認して書き出す</h2></div>
            <div className="shopifyBody">
              <div className="shopifyActions">
                <input type="search" aria-label="絞り込み" placeholder="商品名・型番で絞り込む" value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} />
                <select aria-label="種類" value={kindFilter} onChange={(event) => { setKindFilter(event.target.value); setPage(0); }}>
                  <option value="">すべての種類</option>
                  {Object.entries(KINDS).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                </select>
                <select aria-label="表示する商品" value={stateFilter} onChange={(event) => { setStateFilter(event.target.value); setPage(0); }}>
                  <option value="">すべて</option>
                  <option value="on">書き出す商品</option>
                  <option value="off">書き出さない商品</option>
                  <option value="warn">要確認の商品</option>
                </select>
                <button type="button" className="button secondary" onClick={() => editVisible(true)}>絞り込み結果を全部選ぶ</button>
                <button type="button" className="button secondary" onClick={() => editVisible(false)}>全部外す</button>
              </div>
              <p role="status" className="shopifySummary">
                {items.length.toLocaleString()}商品のうち {included.length.toLocaleString()}商品を書き出します。要確認は {included.filter((item) => item.warnings.length).length.toLocaleString()}商品です。
              </p>
              <p className="subtitle">
                1商品ずつの手直しと「確認済み」は保存され、次にCSVを入れたときも使います（全員で共有）。おちゃのこの商品名か型番が変わった商品は、もう一度確認に出ます。「全部選ぶ」「全部外す」は今回だけです。商品名を空にすると、自動の名前に戻ります。
              </p>
              {editError && <p role="alert" className="shopifyError">{editError}</p>}
              <div className="shopifyTable">
                <table>
                  <thead>
                    <tr><th>出す</th><th>種類</th><th>英語の商品名（直せます）</th><th>型番</th><th>元の価格</th><th>海外価格</th><th>在庫 → 海外</th><th>重さ</th><th>確認</th></tr>
                  </thead>
                  <tbody>
                    {visible.slice(currentPage * PER_PAGE, (currentPage + 1) * PER_PAGE).map((item, index) => (
                      <tr key={`${item.key}:${currentPage * PER_PAGE + index}`} className={item.include ? undefined : "off"}>
                        <td><input type="checkbox" aria-label={`${item.ja} を書き出す`} checked={item.include} disabled={!item.canInclude} onChange={(event) => edit(item, { include: event.target.checked })} /></td>
                        <td>
                          <select aria-label="種類" value={item.kind} onChange={(event) => edit(item, { kind: event.target.value as Kind })}>
                            {Object.entries(KINDS).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                          </select>
                        </td>
                        <td><CommitInput type="text" aria-label="英語の商品名" value={item.title} onCommit={(title) => edit(item, { title: title.trim() })} /><small>{item.ja}</small></td>
                        <td>{item.code}</td>
                        <td className="number">{item.yen === null ? "-" : `${item.yen.toLocaleString()}円`}</td>
                        <td className="number">{item.price ? `${Number(item.price).toLocaleString()} ${settings.currency}` : "-"}</td>
                        <td className="number">{item.stock ?? "?"} → {item.qty}</td>
                        <td className="number">{item.weight}g</td>
                        <td>
                          <span className="warning">{[!item.include && item.skip ? `対象外: ${item.skip}` : "", ...item.warnings].filter(Boolean).join(" / ")}</span>
                          {item.warnings.length + item.confirmed.length > 0 && (
                            <label className="shopifyCheck" title={item.confirmed.join(" / ")}>
                              <input
                                type="checkbox"
                                aria-label={`${item.ja} を確認済みにする`}
                                checked={!item.warnings.length}
                                onChange={(event) => edit(item, { confirmed: event.target.checked ? [...item.confirmed, ...item.warnings] : [] })}
                              />
                              確認済み
                            </label>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="shopifyActions">
                <button type="button" className="button secondary" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>前へ</button>
                <span>{currentPage + 1} / {pages}ページ（{visible.length.toLocaleString()}商品）</span>
                <button type="button" className="button secondary" disabled={currentPage >= pages - 1} onClick={() => setPage(currentPage + 1)}>次へ</button>
              </div>
              <div className="shopifyActions">
                {shopifyReady && (
                  <button type="button" className="button" disabled={registering || !registerItems.length} onClick={() => void registerShopify()}>
                    {registering ? "登録中…" : `Shopifyに登録（${registerItems.length.toLocaleString()}件${registerItems.length > included.length ? `。0円・在庫0の${(registerItems.length - included.length).toLocaleString()}件を含む` : ""}）`}
                  </button>
                )}
                <button type="button" className={shopifyReady ? "button secondary" : "button"} disabled={!included.length} onClick={download}>Shopify用CSVを書き出す</button>
                <button type="button" className="button secondary" disabled={!included.length} onClick={downloadCustoms}>税関用CSVを書き出す</button>
                <span role="status">{result}</span>
              </div>
              <p className="subtitle">{shopifyReady ? "「Shopifyに登録」なら、写真・価格・HSコード・原産国まで入ります。登録したあと、admin の「Shopify 連携」のボタンを押してください。CSVで入れたときは、" : ""}税関用CSV（原産国・HSコード）は、商品を取り込んだあとに、Shopify の「設定 → 税金と関税 → 税関情報」から取り込みます。</p>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
