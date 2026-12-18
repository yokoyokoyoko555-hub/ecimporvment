import type { PoolClient } from "pg";
import { z } from "zod";
import { renderProductName } from "@/lib/product-name";
import { resolveProductCode } from "@/lib/product-code";
import { onePieceDefaultSalePrice } from "@/lib/onepiece-price";
import { ochanokoCategoryName, ochanokoSubcategoryName } from "@/lib/catalog-category";
import { OCHANOKO_GROUP_OPTIONS, withDefaultDamagedSaleGroup } from "@/lib/ochanoko-groups";

type Queryable = Pick<PoolClient, "query">;

/** カードを足すときのカテゴリ・サブカテゴリ・部門ID。その取込のほかの商品で一番多いものに合わせる */
export async function importDefaults(db: Queryable, batch: { id: string; source_type: string; set_name: string }, templateDisplayName: string) {
  const usual = await db.query<{ category: string | null; subcategory: string | null }>(
    `SELECT p.category,p.subcategory FROM products p JOIN cards c ON c.id=p.card_id
    WHERE c.import_batch_id=$1 AND p.product_code NOT LIKE '%dmg'
    GROUP BY p.category,p.subcategory ORDER BY count(*) DESC LIMIT 1`,
    [batch.id],
  );
  const department = await db.query<{ department_id: string }>(
    `SELECT p.department_id FROM products p JOIN cards c ON c.id=p.card_id
    WHERE c.import_batch_id=$1 AND coalesce(p.department_id,'')<>''
    GROUP BY p.department_id ORDER BY count(*) DESC LIMIT 1`,
    [batch.id],
  );
  return {
    departmentId: department.rows[0]?.department_id || "",
    category:
      usual.rows[0]?.category ||
      (batch.source_type.startsWith("manual:") ? templateDisplayName : ochanokoCategoryName(batch.source_type, batch.source_type)),
    subcategory: usual.rows[0]?.subcategory ?? (batch.source_type === "onepiece" ? "" : ochanokoSubcategoryName(batch.set_name)),
  };
}

/** レアリティがおちゃのこのグループにあれば、それを最初のグループにする（例: リーダーパラレル） */
export function suggestedGroup(rarity: string | null | undefined) {
  const value = (rarity || "").trim();
  return (OCHANOKO_GROUP_OPTIONS as readonly string[]).includes(value) ? value : "";
}

// 手動でカードを登録する（「カードを手動登録」の新しい取込と、取込の画面の「カードを追加」で同じ決まりを使う）

export const manualCardSchema = z.object({
  cardName: z.string().trim().min(1, "カード名を入力してください").max(200),
  cardNumber: z.string().trim().min(1, "型番を入力してください").max(80),
  rarity: z.string().trim().max(40).nullable().optional(),
  colors: z.array(z.string().trim().min(1).max(30)).max(10).default([]),
  isParallel: z.boolean().default(false),
  createDamaged: z.boolean().default(false),
  imageUrl: z
    .union([z.string().url("画像URLを確認してください"), z.literal("")])
    .nullable()
    .optional(),
  productCode: z
    .string()
    .trim()
    .max(100)
    .regex(
      /^[A-Za-z0-9_-]*$/,
      "商品コードは半角英数字・ハイフン・アンダーバーで入力してください",
    )
    .optional(),
  productName: z.string().trim().max(300).optional(),
  salePrice: z.number().int().min(0).nullable().optional(),
  costPrice: z.number().int().min(0).nullable().optional(),
  initialStock: z.number().int().min(0).nullable().default(null),
  departmentId: z.string().trim().max(50).nullable().optional(),
  category: z.string().trim().max(200).nullable().optional(),
  subcategory: z.string().trim().max(200).nullable().optional(),
  groupName: z.string().trim().max(500).nullable().optional(),
  exportEnabled: z.boolean().default(true),
});

export type ManualCard = z.infer<typeof manualCardSchema>;

export type ManualTemplateRow = {
  template_text: string;
  multiple_colors_label: string | null;
  display_name: string;
};

export function productCountOf(cards: ManualCard[]) {
  return cards.reduce((count, card) => count + (card.createDamaged ? 2 : 1), 0);
}

/** 取込の種類（source_type）から、商品名テンプレートのタイトルを出す。手動の取込は「manual:onepiece」の形 */
export function titleKeyOfSourceType(sourceType: string) {
  return sourceType.startsWith("manual:") ? sourceType.slice("manual:".length) : sourceType;
}

/**
 * パラレルの見分け（variation_code）。取込の画面は型番と見分けで商品を探すので、同じ型番で使っていない番号にする。
 * 例: ティアワンメディアの取込に ST37-001 の P1 があれば、足すパラレルは P2。
 */
export function nextParallelCode(usedCodes: string[]) {
  const used = new Set(
    usedCodes
      .map((code) => /^P(\d+)$/i.exec(code.replace(/D$/i, ""))?.[1])
      .filter((value): value is string => Boolean(value))
      .map(Number),
  );
  let number = 1;
  while (used.has(number)) number += 1;
  return `P${number}`;
}

async function variationCodeFor(client: PoolClient, card: ManualCard, reserved: Map<string, string[]>) {
  if (!card.isParallel) return "N";
  const key = card.cardNumber.toUpperCase();
  if (!reserved.has(key)) {
    const result = await client.query<{ variation_code: string }>(
      "SELECT DISTINCT variation_code FROM cards WHERE upper(card_number)=$1",
      [key],
    );
    reserved.set(key, result.rows.map((row) => row.variation_code));
  }
  const used = reserved.get(key)!;
  const code = nextParallelCode(used);
  used.push(code);
  return code;
}

/**
 * ワンピースのパラレルのレアリティを、ティアワンメディアの取込と同じ書き方にする（商品名の【】に入る）。
 * L → リーダーパラレル、ほかは パラレル。「スーパーパラレル」「SP」など、もう書いてあればそのまま。
 */
export function onePieceParallelRarity(rarity: string | null | undefined) {
  const value = (rarity || "").trim();
  if (/パラレル|^SP/.test(value)) return value;
  return value.toUpperCase() === "L" ? "リーダーパラレル" : "パラレル";
}

/** カードと商品（傷ありも）を取込に足す。BEGIN〜COMMIT は呼ぶ側で行う */
export async function insertManualCards(
  client: PoolClient,
  options: {
    batchId: string;
    titleKey: string;
    setCode: string;
    template: ManualTemplateRow;
    defaultCategory: string;
    defaultSubcategory: string;
    cards: ManualCard[];
  },
) {
  const reserved = new Map<string, string[]>();
  for (const input of options.cards) {
    const card =
      options.titleKey === "onepiece" && input.isParallel ? { ...input, rarity: onePieceParallelRarity(input.rarity) } : input;
    const category = card.category || options.defaultCategory;
    const subcategory = card.subcategory || options.defaultSubcategory;
    const productCode = await resolveProductCode(client, options.titleKey, card.cardNumber, card.productCode);
    const variationCode = await variationCodeFor(client, card, reserved);
    const sourceKey = `manual-${card.cardNumber}-${variationCode}-${crypto.randomUUID().slice(0, 8)}`;
    const cardResult = await client.query<{ id: string }>(
      `INSERT INTO cards(
      import_batch_id, source_key, card_number, variation_code, rarity, is_parallel, card_name, colors, source_image_url, raw_data)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [
        options.batchId,
        sourceKey,
        card.cardNumber,
        variationCode,
        card.rarity || null,
        card.isParallel,
        card.cardName,
        card.colors,
        card.imageUrl || null,
        JSON.stringify({ entryType: "manual" }),
      ],
    );
    const generatedName = renderProductName(
      {
        templateText: options.template.template_text,
        multipleColorsLabel: options.template.multiple_colors_label,
      },
      {
        name: card.cardName,
        rarity: card.rarity,
        colors: card.colors,
        cardNumber: card.cardNumber,
        setCode: options.setCode,
        isParallel: card.isParallel,
      },
    );
    const salePrice =
      card.salePrice ?? (options.titleKey === "onepiece" ? onePieceDefaultSalePrice(card.rarity) : null);
    await client.query(
      `INSERT INTO products(
      card_id, product_code, product_name, sale_price, cost_price, initial_stock, department_id, category, subcategory, image_file_name, group_name, export_enabled)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        cardResult.rows[0].id,
        productCode,
        card.productName || generatedName,
        salePrice,
        card.costPrice ?? null,
        card.initialStock,
        card.departmentId || null,
        category,
        subcategory,
        card.imageUrl ? `${productCode}.jpg` : null,
        card.groupName || null,
        card.exportEnabled,
      ],
    );
    if (!card.createDamaged) continue;

    const damagedCode = `${productCode}dmg`;
    const existingDamaged = await client.query(
      "SELECT 1 FROM legacy_product_codes WHERE product_code=$1 UNION ALL SELECT 1 FROM products WHERE product_code=$1 LIMIT 1",
      [damagedCode],
    );
    if (existingDamaged.rowCount) throw new Error(`傷あり商品コード「${damagedCode}」はすでに使用されています`);
    const damagedCard = await client.query<{ id: string }>(
      `INSERT INTO cards(
      import_batch_id, source_key, card_number, variation_code, rarity, is_parallel, card_name, colors, source_image_url, raw_data)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [
        options.batchId,
        `${sourceKey}-dmg`,
        card.cardNumber,
        `${variationCode}D`,
        card.rarity || null,
        card.isParallel,
        card.cardName,
        card.colors,
        card.imageUrl || null,
        JSON.stringify({ entryType: "manual", condition: "A-", damaged: true }),
      ],
    );
    await client.query(
      `INSERT INTO products(
      card_id, product_code, product_name, sale_price, cost_price, initial_stock, department_id, category, subcategory, group_name, image_file_name)
      VALUES($1,$2,$3,$4,NULL,NULL,$5,$6,$7,$8,$9)`,
      [
        damagedCard.rows[0].id,
        damagedCode,
        `【傷あり特価】[状態A-] ${card.productName || generatedName}`,
        salePrice,
        card.departmentId || null,
        category,
        subcategory,
        withDefaultDamagedSaleGroup(card.groupName),
        card.imageUrl ? `${productCode}.jpg` : null,
      ],
    );
  }
}
