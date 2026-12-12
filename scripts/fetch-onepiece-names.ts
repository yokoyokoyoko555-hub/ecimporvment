// 公式カードリスト（日本語・英語）から「型番 → 日本語名・公式英語名」の表を作り直す。
// 新しい弾が英語版の公式リストに載ったら実行する: npx tsx scripts/fetch-onepiece-names.ts
import { writeFileSync } from "node:fs";
import * as cheerio from "cheerio";

const SITES = { ja: "https://www.onepiece-cardgame.com", en: "https://en.onepiece-cardgame.com" };
const PAUSE = 2000;
const clean = (value: string) => value.replace(/\s+/g, " ").trim();

async function load(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  const $ = cheerio.load(await response.text());
  await new Promise((resolve) => setTimeout(resolve, PAUSE));
  return $;
}

async function fetchNames(site: string) {
  const names = new Map<string, Set<string>>();
  const top = await load(`${site}/cardlist/`);
  const series = [...new Set(top("select[name=series] option").map((_, option) => top(option).attr("value") || "").get().filter(Boolean))];
  if (series.length < 50) throw new Error(`${site}: 弾の一覧が読めない（${series.length}件）`);
  for (const id of series) {
    const $ = await load(`${site}/cardlist/?series=${id}`);
    const cards = $("dl.modalCol");
    console.error(site, id, cards.length);
    if (!cards.length) console.error(`  注意: カードが0件 ${site} ${id}`);
    cards.each((_, card) => {
      const code = clean($(card).find(".infoCol span").first().text()).toUpperCase();
      const name = clean($(card).find(".cardName").first().text());
      if (code && name) names.set(code, (names.get(code) || new Set()).add(name));
    });
  }
  return names;
}

async function main() {
  const [ja, en] = await Promise.all([fetchNames(SITES.ja), fetchNames(SITES.en)]);
  const lines: string[] = [];
  for (const code of [...en.keys()].sort()) {
    const english = [...en.get(code)!];
    const japanese = [...(ja.get(code) || [])];
    if (english.length > 1 || japanese.length > 1) console.error("表記が複数:", code, japanese, english);
    if (!japanese.length) console.error("日本語の公式リストにない:", code, english);
    lines.push(`  ${JSON.stringify(code)}: [${JSON.stringify(japanese[0] || "")}, ${JSON.stringify(english[0])}],`);
  }
  const waiting = [...ja.keys()].filter((code) => !en.has(code)).sort();
  console.error(`日本語 ${ja.size} / 英語 ${en.size} / 英語版がまだない ${waiting.length}: ${waiting.join(" ")}`);
  writeFileSync(
    new URL("../lib/onepiece-names.ts", import.meta.url),
    `// 自動生成（scripts/fetch-onepiece-names.ts、${new Date().toISOString().slice(0, 10)} 取得）。手で直さない\n` +
      `// 型番: [日本語の公式名, 英語の公式名]\nexport const ONEPIECE_NAMES: Record<string, readonly [string, string]> = {\n${lines.join("\n")}\n};\n`,
  );
}

main().catch((error) => { console.error(error); process.exit(1); });
