import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import "./sidebar.css";
import { currentUser } from "@/lib/auth";
import { LogoutButton } from "./logout-button";

export const metadata: Metadata = { title: "CardFlow", description: "トレーディングカード商品登録支援" };

const nav = [{ href: "/", label: "ダッシュボード" }, { href: "/imports", label: "取込" }, { href: "/products", label: "商品" }, { href: "/existing-products", label: "既存商品" }, { href: "/exports", label: "出力" }, { href: "/settings", label: "設定" }, { href: "/guide", label: "使い方" }, { href: "/shopify", label: "海外EC（Shopify）" }, { href: "/psa", label: "PSA" }, { href: "/sealed-boxes", label: "未開封BOX" }, { href: "/sealed-files", label: "未開封ファイル" }, { href: "/sealed-other", label: "その他未開封品" }];

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const user = await currentUser();
  if (!user) return <html lang="ja"><body>{children}</body></html>;
  return <html lang="ja"><body><div className="shell">
    <aside className="sidebar"><div className="brand"><span className="brandMark">CF</span><div>CardFlow<small>商品登録支援</small></div></div>
      <nav>{nav.map((item) => <Link key={item.href} href={item.href}>{item.label}</Link>)}</nav>
      <div className="environment">
        <div>{user.name}</div>
        <div className="accountLinks"><Link href="/accounts">アカウント</Link><LogoutButton /></div>
      </div>
    </aside>
    <main className="main">{children}</main>
  </div></body></html>;
}
