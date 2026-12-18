"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { renderProductName } from "@/lib/product-name";
import { productImagePreviewUrl } from "@/lib/image-preview";
import {
  OCHANOKO_GROUP_OPTIONS,
  parseOchanokoGroups,
  toggleOchanokoGroup,
} from "@/lib/ochanoko-groups";

// 取込の画面の「カードを追加」。取込の画面のカードと同じ形で入力する

export type AddCardsTemplate = { templateText: string; multipleColorsLabel: string | null };

type NewCard = {
  key: string;
  cardNumber: string;
  cardName: string;
  rarity: string;
  colorsText: string;
  isParallel: boolean;
  imageUrl: string;
  productName: string;
  productNameEdited: boolean;
  productCode: string;
  salePrice: string;
  initialStock: string;
  departmentId: string;
  category: string;
  subcategory: string;
  groupName: string;
  groupEdited: boolean;
  exportEnabled: boolean;
  createDamaged: boolean;
};

const colorsOf = (text: string) =>
  text
    .split(/[、,，・\s]/)
    .map((value) => value.trim())
    .filter(Boolean);

/** ワンピースのパラレルは、取込と同じ書き方のレアリティにする（サーバーと同じ決まり） */
function shownRarity(card: NewCard, titleKey: string) {
  const value = card.rarity.trim();
  if (titleKey !== "onepiece" || !card.isParallel) return value;
  if (/パラレル|^SP/.test(value)) return value;
  return value.toUpperCase() === "L" ? "リーダーパラレル" : "パラレル";
}

export function AddCardsForm({
  batchId,
  titleKey,
  setCode,
  sourceType,
  template,
  defaults,
}: {
  batchId: string;
  titleKey: string;
  setCode: string;
  sourceType: string;
  template: AddCardsTemplate;
  defaults: { category: string; subcategory: string; departmentId: string };
}) {
  const router = useRouter();
  const newCard = (): NewCard => ({
    key: crypto.randomUUID(),
    cardNumber: "",
    cardName: "",
    rarity: "",
    colorsText: "",
    isParallel: true,
    imageUrl: "",
    productName: "",
    productNameEdited: false,
    productCode: "",
    salePrice: "",
    initialStock: "",
    departmentId: defaults.departmentId,
    category: defaults.category,
    subcategory: defaults.subcategory,
    groupName: "",
    groupEdited: false,
    exportEnabled: true,
    createDamaged: false,
  });
  const [cards, setCards] = useState<NewCard[]>(() => [newCard()]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  function generatedName(card: NewCard) {
    return renderProductName(template, {
      name: card.cardName || "カード名",
      rarity: shownRarity(card, titleKey),
      colors: colorsOf(card.colorsText),
      cardNumber: card.cardNumber || "型番",
      setCode,
      isParallel: card.isParallel,
    });
  }

  function update(key: string, patch: Partial<NewCard>) {
    setCards((current) =>
      current.map((card) => {
        if (card.key !== key) return card;
        const next = { ...card, ...patch };
        if (!next.productNameEdited) next.productName = "";
        if (!next.groupEdited) {
          const rarity = shownRarity(next, titleKey);
          next.groupName = (OCHANOKO_GROUP_OPTIONS as readonly string[]).includes(rarity) ? rarity : "";
        }
        return next;
      }),
    );
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setMessage("追加しています…");
    const payload = {
      cards: cards.map((card) => ({
        cardName: card.cardName,
        cardNumber: card.cardNumber,
        rarity: card.rarity || null,
        colors: colorsOf(card.colorsText),
        isParallel: card.isParallel,
        createDamaged: card.createDamaged,
        imageUrl: card.imageUrl || null,
        productCode: card.productCode || undefined,
        productName: card.productNameEdited ? card.productName || undefined : undefined,
        salePrice: card.salePrice === "" ? null : Number(card.salePrice),
        initialStock: card.initialStock === "" ? null : Number(card.initialStock),
        departmentId: card.departmentId || null,
        category: card.category || null,
        subcategory: card.subcategory || null,
        groupName: card.groupName || null,
        exportEnabled: card.exportEnabled,
      })),
    };
    try {
      const response = await fetch(`/api/imports/${batchId}/cards`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "追加できませんでした");
      router.push(`/imports/${batchId}`);
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "追加できませんでした");
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <div className="productCards">
        {cards.map((card) => {
          const preview = card.imageUrl ? productImagePreviewUrl(sourceType, card.imageUrl) : null;
          const groups = parseOchanokoGroups(card.groupName);
          return (
            <article className="productCard" key={card.key}>
              <div className="productImage">
                {preview ? <img src={preview} alt={card.cardName} /> : <span>画像なし</span>}
              </div>
              <div className="productFields">
                <div className="cardMeta">
                  <b>{card.cardNumber || "型番"}</b>
                  {shownRarity(card, titleKey) && <span>{shownRarity(card, titleKey)}</span>}
                  {colorsOf(card.colorsText).length > 0 && <span>{colorsOf(card.colorsText).join("・")}</span>}
                </div>
                <div className="smallFields addCardBasics">
                  <div className="field">
                    <label>型番 *</label>
                    <input value={card.cardNumber} required placeholder="ST37-001"
                      onChange={(e) => update(card.key, { cardNumber: e.target.value.trim() })} />
                  </div>
                  <div className="field">
                    <label>カード名 *</label>
                    <input value={card.cardName} required
                      onChange={(e) => update(card.key, { cardName: e.target.value })} />
                  </div>
                  <div className="field">
                    <label>レアリティ</label>
                    <input value={card.rarity}
                      placeholder={titleKey === "onepiece" && card.isParallel ? "L ならリーダーパラレル" : undefined}
                      onChange={(e) => update(card.key, { rarity: e.target.value })} />
                  </div>
                  <div className="field">
                    <label>色</label>
                    <input value={card.colorsText} placeholder="赤、青"
                      onChange={(e) => update(card.key, { colorsText: e.target.value })} />
                  </div>
                </div>
                <div className="field">
                  <label>画像URL</label>
                  <input type="url" value={card.imageUrl} placeholder="https://..."
                    onChange={(e) => update(card.key, { imageUrl: e.target.value.trim() })} />
                </div>
                <div className="field">
                  <label>商品名</label>
                  <input value={card.productNameEdited ? card.productName : generatedName(card)}
                    onChange={(e) => update(card.key, { productName: e.target.value, productNameEdited: true })} />
                </div>
                <div className="field">
                  <label>商品コード</label>
                  <input value={card.productCode} pattern="[A-Za-z0-9_-]+"
                    placeholder={titleKey === "onepiece" ? "空欄なら枝番の続きで自動（例：ST37001-03）" : "半角英数字・ハイフン・アンダーバー"}
                    required={titleKey !== "onepiece"}
                    onChange={(e) => update(card.key, { productCode: e.target.value.trim() })} />
                </div>
                <div className="smallFields">
                  <div className="field">
                    <label>販売価格</label>
                    <input type="number" min="0" value={card.salePrice}
                      onChange={(e) => update(card.key, { salePrice: e.target.value })} />
                  </div>
                  <div className="field">
                    <label>在庫</label>
                    <input type="number" min="0" value={card.initialStock}
                      onChange={(e) => update(card.key, { initialStock: e.target.value })} />
                  </div>
                  <div className="field">
                    <label>部門ID</label>
                    <input value={card.departmentId}
                      onChange={(e) => update(card.key, { departmentId: e.target.value })} />
                  </div>
                </div>
                <div className="field">
                  <label>おちゃのこカテゴリ（タイトル）</label>
                  <input value={card.category}
                    onChange={(e) => update(card.key, { category: e.target.value })} />
                </div>
                <div className="field">
                  <label>おちゃのこサブカテゴリ（収録名）{sourceType === "onepiece" ? "・任意" : ""}</label>
                  <input value={card.subcategory}
                    onChange={(e) => update(card.key, { subcategory: e.target.value })} />
                </div>
                <div className="field">
                  <label>おちゃのこグループ</label>
                  <details className="groupSelector">
                    <summary>{groups.length ? groups.join("、") : "未設定"}</summary>
                    <div className="groupOptions">
                      {OCHANOKO_GROUP_OPTIONS.map((group) => (
                        <label key={group}>
                          <input type="checkbox" checked={groups.includes(group)}
                            onChange={(e) => update(card.key, {
                              groupName: toggleOchanokoGroup(card.groupName, group, e.target.checked),
                              groupEdited: true,
                            })} />
                          {group}
                        </label>
                      ))}
                    </div>
                  </details>
                </div>
                <div className="productActions">
                  <label>
                    <input type="checkbox" checked={card.isParallel}
                      onChange={(e) => update(card.key, { isParallel: e.target.checked })} />{" "}
                    パラレル
                  </label>
                  <label>
                    <input type="checkbox" checked={card.exportEnabled}
                      onChange={(e) => update(card.key, { exportEnabled: e.target.checked })} />{" "}
                    出力対象
                  </label>
                  <label className="createDamaged">
                    <input type="checkbox" checked={card.createDamaged}
                      onChange={(e) => update(card.key, { createDamaged: e.target.checked })} />{" "}
                    傷あり商品も作成
                  </label>
                  {cards.length > 1 && (
                    <button type="button" className="button secondary"
                      onClick={() => setCards((current) => current.filter((item) => item.key !== card.key))}>
                      このカードを消す
                    </button>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
      <div className="addCardsFooter">
        <button type="button" className="button secondary" onClick={() => setCards((current) => [...current, newCard()])}>
          ＋ もう1枚
        </button>
        <span role="status">{message}</span>
        <button className="button" type="submit" disabled={saving}>
          {saving ? "追加中…" : `${cards.length}件をこの取込に追加`}
        </button>
      </div>
    </form>
  );
}
