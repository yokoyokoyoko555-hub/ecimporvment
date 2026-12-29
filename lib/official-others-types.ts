// スリーブ・プレイマット・カードコレクションのまとめて取得で、画面とサーバーの両方で使うもの
export type SupplyType = "sleeve" | "playmat" | "file";
export const SUPPLY_LABELS: Record<SupplyType, string> = { sleeve: "スリーブ", playmat: "プレイマット", file: "カードコレクション（ファイル）" };
/** HS コード。スリーブはプラスチック、プレイマットは布と発泡ゴム（2026-12-30 決定。税関のマウスパッドの例 4016.10）、カードコレクションはカード */
export const SUPPLY_HS_CODES: Record<SupplyType, string> = { sleeve: "3926.90", playmat: "4016.10", file: "9504.40" };
/** 続き番号のコードを n 個先にする（SV10-133 → SV10-135） */
export const codeAfter = (code: string, n: number) =>
  code.replace(/\d+$/, (digits) => String(Number(digits) + n).padStart(digits.length, "0"));
