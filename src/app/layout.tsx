import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Product OS App",
  description: "Monolito self-hosted para operar Product OS",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" className="h-full antialiased">
      <body className="min-h-full flex flex-col font-sans">{children}</body>
    </html>
  );
}
