import { NextResponse } from "next/server";
import JSZip from "jszip";
import iconv from "iconv-lite";
import { z } from "zod";
import { pool } from "@/lib/db";
import {
  csvLine,
  OCHANOKO_DEFAULT_PUBLICATION_STATUS,
  ochanokoHeaders,
} from "@/lib/csv";
import { ochanokoImagePath } from "@/lib/catalog-category";
import {
  DEFAULT_PRODUCT_DESCRIPTION_TEMPLATE,
  renderProductDescription,
} from "@/lib/product-description";
import { compareProductsForExport } from "@/lib/product-sort";
import { prepareImageForExport } from "@/lib/image-export";

interface ProductRow {
  ochanoko_product_number: string | null;
  product_code: string;
  product_name: string;
  sale_price: number | null;
  cost_price: number | null;
  initial_stock: number | null;
  department_id: string | null;
  category: string | null;
  subcategory: string | null;
  group_name: string | null;
  description_html: string | null;
  image_file_name: string | null;
  source_image_url: string | null;
  card_number: string;
  variation_code: string;
  card_name: string;
  rarity: string | null;
  colors: string[];
  source_type: string;
  set_name: string;
  set_code: string | null;
  traits: string | null;
  description_template: string | null;
}
const querySchema = z.object({
  batch: z.string().uuid(),
  type: z.enum(["ochanoko", "smaregi", "images"]),
});

async function load(batchId: string) {
  if (!pool) throw new Error("データベースが接続されていません");
  return (
    await pool.query<ProductRow>(
      `SELECT legacy.product_number ochanoko_product_number,p.product_code,p.product_name,p.sale_price,p.cost_price,p.initial_stock,p.department_id,p.category,p.subcategory,p.group_name,p.description_html,p.image_file_name,c.source_image_url,c.card_number,c.variation_code,c.card_name,c.rarity,c.colors,c.traits,b.source_type,b.set_name,b.set_code,d.template_text description_template
    FROM cards c
    JOIN products p ON p.card_id=c.id
    JOIN import_batches b ON b.id=c.import_batch_id
    LEFT JOIN product_description_templates d ON d.title_key=(CASE WHEN b.source_type LIKE 'manual:%' THEN substring(b.source_type from 8) ELSE b.source_type END)
    LEFT JOIN LATERAL(
      SELECT existing.product_number FROM legacy_ochanoko_products existing
      WHERE existing.title_key=(CASE WHEN b.source_type LIKE 'manual:%' THEN substring(b.source_type from 8) ELSE b.source_type END)
        AND lower(existing.product_code)=lower(p.product_code)
      ORDER BY existing.updated_at DESC LIMIT 1
    )legacy ON true
    WHERE c.import_batch_id=$1 AND p.export_enabled=true ORDER BY c.card_number,c.variation_code,p.created_at`,
      [batchId],
    )
  ).rows;
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const parsed = querySchema.safeParse({
      batch: url.searchParams.get("batch"),
      type: url.searchParams.get("type"),
    });
    if (!parsed.success)
      return NextResponse.json(
        { error: "出力条件が正しくありません" },
        { status: 400 },
      );
    const products = (await load(parsed.data.batch)).sort((a, b) =>
      compareProductsForExport(
        {
          sourceType: a.source_type,
          variationCode: a.variation_code,
          rarity: a.rarity,
          cardNumber: a.card_number,
        },
        {
          sourceType: b.source_type,
          variationCode: b.variation_code,
          rarity: b.rarity,
          cardNumber: b.card_number,
        },
      ),
    );
    if (!products.length)
      return NextResponse.json(
        { error: "出力対象の商品がありません" },
        { status: 422 },
      );

    if (parsed.data.type === "smaregi") {
      const invalid = products.filter(
        (product) => !product.department_id || !product.product_code,
      );
      if (invalid.length)
        return NextResponse.json(
          {
            error: `スマレジ必須項目が未入力の商品が${invalid.length}件あります。部門ID・商品コードを確認してください。`,
          },
          { status: 422 },
        );
      const lines = [
        csvLine([
          "商品ID",
          "部門ID",
          "商品コード",
          "商品名",
          "原価",
          "商品単価",
          "免税区分",
        ]),
        ...products.map((product) =>
          csvLine([
            "",
            product.department_id,
            product.product_code,
            product.product_name,
            product.cost_price,
            product.sale_price,
            0,
          ]),
        ),
      ];
      return file(
        iconv.encode(lines.join("\r\n") + "\r\n", "cp932"),
        "text/csv",
        "smaregi.csv",
      );
    }

    if (parsed.data.type === "ochanoko") {
      const invalid = products.filter(
        (product) =>
          !product.category ||
          (product.source_type !== "onepiece" && !product.subcategory) ||
          !product.product_code,
      );
      if (invalid.length)
        return NextResponse.json(
          {
            error: `おちゃのこ必須項目が未入力の商品が${invalid.length}件あります。カテゴリ・商品コード${products[0]?.source_type === "onepiece" ? "" : "・サブカテゴリ"}を確認してください。`,
          },
          { status: 422 },
        );
      const headers = ochanokoHeaders();
      if (headers.length !== 193)
        return NextResponse.json(
          { error: `おちゃのこCSVの列数エラーです（${headers.length}列）` },
          { status: 500 },
        );
      // おちゃのこは新しく登録した商品（商品番号の大きい順）から一覧に出すため、
      // CSVは表示したい順の逆で並べる（最後の行が一覧の先頭になる）。
      const rows = [...products].reverse().map((product) => {
        const values = Array(193).fill("");
        const set = (name: string, value: unknown) => {
          const index = headers.indexOf(name);
          if (index >= 0) values[index] = value ?? "";
        };
        set("商品番号", product.ochanoko_product_number);
        set("商品名", product.product_name);
        set("型番/品番", product.product_code);
        set("カテゴリ", product.category);
        set("サブカテゴリ", product.subcategory);
        set("グループ", product.group_name);
        set("販売価格", product.sale_price);
        set("ポイント発行除外", 1);
        set("在庫数", product.initial_stock);
        set(
          "メイン写真",
          ochanokoImagePath(product.source_type, product.image_file_name),
        );
        const description =
          product.description_html ||
          renderProductDescription(
            product.description_template ||
              DEFAULT_PRODUCT_DESCRIPTION_TEMPLATE,
            {
              productName: product.product_name,
              cardName: product.card_name,
              rarity: product.rarity,
              colors: product.colors,
              cardNumber: product.card_number,
              setName: product.set_name,
              setCode: product.set_code,
              traits: product.traits,
            },
          );
        set("説明", description);
        set("SEO：タイトル", product.product_name);
        set(
          "SEO：ディスクリプション",
          `${product.product_name}の商品詳細です。`,
        );
        set("公開状態", OCHANOKO_DEFAULT_PUBLICATION_STATUS);
        return csvLine(values);
      });
      return file(
        Buffer.from(
          `\uFEFF${[csvLine(headers), ...rows].join("\r\n")}\r\n`,
          "utf8",
        ),
        "text/csv",
        "ochanoko.csv",
      );
    }

    const zip = new JSZip();
    const manifest = [
      csvLine([
        "商品コード",
        "カード番号",
        "画像ファイル名",
        "取得元URL",
        "結果",
      ]),
    ];
    for (let start = 0; start < products.length; start += 8) {
      await Promise.all(
        products.slice(start, start + 8).map(async (product) => {
          if (!product.source_image_url) {
            manifest.push(
              csvLine([
                product.product_code,
                product.card_number,
                "",
                "",
                "画像URLなし",
              ]),
            );
            return;
          }
          const name = product.image_file_name || `${product.product_code}.png`;
          try {
            const response = await fetch(product.source_image_url, {
              signal: AbortSignal.timeout(15000),
            });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const downloaded = new Uint8Array(await response.arrayBuffer());
            zip.file(
              name,
              await prepareImageForExport(product.source_type, downloaded),
            );
            manifest.push(
              csvLine([
                product.product_code,
                product.card_number,
                name,
                product.source_image_url,
                "取得成功",
              ]),
            );
          } catch {
            manifest.push(
              csvLine([
                product.product_code,
                product.card_number,
                name,
                product.source_image_url,
                "取得失敗",
              ]),
            );
          }
        }),
      );
    }
    zip.file(
      "manifest.csv",
      iconv.encode(manifest.join("\r\n") + "\r\n", "cp932"),
    );
    return file(
      await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" }),
      "application/zip",
      "images.zip",
    );
  } catch (error) {
    console.error(error);
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "出力処理に失敗しました",
      },
      { status: 500 },
    );
  }
}

function file(body: Uint8Array, type: string, name: string) {
  return new NextResponse(new Uint8Array(body).buffer, {
    headers: {
      "Content-Type": type,
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
