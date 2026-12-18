import { z } from "zod";
import { KINDS } from "./shopify-csv";

// 「海外EC（Shopify）」の画面から Shopify に直接登録するときに送る商品の形（/api/shopify/register）
export const shopifyRegisterItemSchema = z.object({
  code: z.string().trim().min(1).max(100),
  handle: z.string().trim().min(1).max(255),
  title: z.string().trim().min(1).max(255),
  description: z.string().max(20_000),
  kind: z.enum(Object.keys(KINDS) as [keyof typeof KINDS, ...(keyof typeof KINDS)[]]),
  tags: z.string().max(2_000),
  images: z.array(z.string().url()).max(20),
  price: z.string().regex(/^\d+(\.\d{1,2})?$/, "価格を確認してください"),
  weight: z.number().min(0).max(100_000),
  qty: z.number().int().min(0).max(100_000),
  language: z.string().max(40),
});
