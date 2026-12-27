import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { Tips } from "@/components/Tips";
import { APP_NAME } from "@/lib/name";
import "./globals.css";

const ui = Inter({ subsets: ["latin"], variable: "--font-ui", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-mono", display: "swap" });

export const metadata: Metadata = {
  title: APP_NAME ? { default: APP_NAME, template: `%s · ${APP_NAME}` } : { default: "Library", template: "%s" },
  description: "Find the moments worth stopping on, and keep them.",
  robots: { index: false, follow: false },
};

/* Never at build time: a build has no token, and a page frozen at build
   would show the public answer to a private workspace. */
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${ui.variable} ${mono.variable}`}>
      <body>{children}<Tips /></body>
    </html>
  );
}
