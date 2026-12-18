import { notFound } from "next/navigation";
import Link from "next/link";
import { pool } from "@/lib/db";
import { importDefaults, titleKeyOfSourceType } from "@/lib/manual-cards";
import { AddCardsForm } from "./add-cards-form";
import "../products.css";
import "../damage.css";
import "./add-cards.css";

export const dynamic = "force-dynamic";

// 取込の画面の「カードを追加」: 取込元にないカード（ティアワンメディアにないパラレルなど）を、この取込に手で足す
export default async function AddCardsPage({ params }: { params: Promise<{ id: string }> }) {
  if (!pool) notFound();
  const { id } = await params;
  const batchResult = await pool.query<{ set_name: string; set_code: string | null; source_type: string }>(
    "SELECT set_name,set_code,source_type FROM import_batches WHERE id=$1",
    [id],
  );
  const batch = batchResult.rows[0];
  if (!batch) notFound();
  const titleKey = titleKeyOfSourceType(batch.source_type);
  const result = await pool.query<{ display_name: string; template_text: string; multiple_colors_label: string | null }>(
    "SELECT display_name, template_text, multiple_colors_label FROM product_name_templates WHERE title_key=$1",
    [titleKey],
  );
  const template = result.rows[0];
  const defaults = template ? await importDefaults(pool, { id, ...batch }, template.display_name) : null;
  return <>
    <header className="topline">
      <div>
        <div className="eyebrow">Add cards</div>
        <h1>カードを追加：{batch.set_name}</h1>
        <p className="subtitle">取込元にないカード（パラレルなど）を、この取込に足します。商品コードは空欄なら枝番の続きで付きます。</p>
      </div>
      <div className="headerActions">
        <Link className="button secondary" href={`/imports/${id}`}>取込に戻る</Link>
      </div>
    </header>
    {!template || !defaults
      ? <div className="notice">この取込のタイトル（{titleKey}）の商品名テンプレートがないので、追加できません。</div>
      : <AddCardsForm
          batchId={id}
          titleKey={titleKey}
          setCode={batch.set_code || ""}
          sourceType={batch.source_type}
          template={{ templateText: template.template_text, multipleColorsLabel: template.multiple_colors_label }}
          defaults={defaults}
        />}
  </>;
}
