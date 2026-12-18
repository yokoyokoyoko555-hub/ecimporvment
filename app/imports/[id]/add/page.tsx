import { notFound } from "next/navigation";
import Link from "next/link";
import { pool } from "@/lib/db";
import { titleKeyOfSourceType } from "@/lib/manual-cards";
import { ManualImportForm, type ManualTemplate } from "../../manual/manual-import-form";
import "../../manual/manual.css";
import "../../manual/manual-code.css";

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
  const result = await pool.query<{ title_key: string; display_name: string; template_text: string; multiple_colors_label: string | null }>(
    "SELECT title_key, display_name, template_text, multiple_colors_label FROM product_name_templates WHERE title_key=$1",
    [titleKey],
  );
  const templates: ManualTemplate[] = result.rows.map((item) => ({
    titleKey: item.title_key,
    displayName: item.display_name,
    templateText: item.template_text,
    multipleColorsLabel: item.multiple_colors_label,
  }));
  return <>
    <header className="topline">
      <div>
        <div className="eyebrow">Add cards</div>
        <h1>カードを追加：{batch.set_name}</h1>
        <p className="subtitle">取込元にないカード（パラレルなど）を、この取込に足します。商品コードの枝番は続きから付きます。</p>
      </div>
      <div className="headerActions">
        <Link className="button secondary" href={`/imports/${id}`}>取込に戻る</Link>
      </div>
    </header>
    {templates.length === 0
      ? <div className="notice">この取込のタイトル（{titleKey}）の商品名テンプレートがないので、追加できません。</div>
      : <ManualImportForm templates={templates} addTo={{ batchId: id, titleKey, setName: batch.set_name, setCode: batch.set_code || "" }} />}
  </>;
}
