import type { Metadata } from "next";
import { JetBrains_Mono, Roboto_Condensed, Source_Sans_3 } from "next/font/google";

import "@/styles/vendor/tmz-watch.css";
import "./app.css";

// Families named by the shared-ui font tokens, self-hosted by next/font.
const body = Source_Sans_3({ subsets: ["latin"], weight: ["400", "600", "700"], variable: "--nf-body" });
const head = Roboto_Condensed({ subsets: ["latin"], weight: ["700"], variable: "--nf-head" });
const mono = JetBrains_Mono({ subsets: ["latin"], weight: ["400", "600"], variable: "--nf-mono" });

export const metadata: Metadata = {
  title: "StreamWatch",
  description: "StreamWatch podcast daily episode log",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${body.variable} ${head.variable} ${mono.variable}`}>
      <body data-product="streamwatch">{children}</body>
    </html>
  );
}
