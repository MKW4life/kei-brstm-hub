import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Kei BRSTM Hub",
  description: "Mario Kart Wii向けの音源を試聴し、BRSTMパックを作成できます。",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ja" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
