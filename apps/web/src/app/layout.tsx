import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "@pxm/design-tokens/tokens.css";
import "./globals.css";
import { Footer } from "@/components/footer";
import { Header } from "@/components/header";
import { SITE } from "@/lib/site";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: {
    default: SITE.title,
    template: "%s · PXM AI",
  },
  description: SITE.description,
  applicationName: "PXM AI",
  authors: [{ name: SITE.author, url: SITE.url }],
  creator: SITE.author,
  keywords: [
    "PXM AI",
    "PXM 1.0",
    "local AI",
    "offline LLM",
    "Ollama",
    "GGUF",
    "Q4_K_M",
    "Algeria",
    "Mohamed Said Nadji",
  ],
  openGraph: {
    type: "website",
    url: SITE.url,
    siteName: "PXM AI",
    title: SITE.title,
    description: SITE.description,
    locale: "en_US",
  },
  twitter: {
    card: "summary",
    title: SITE.title,
    description: SITE.description,
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#09090b" },
    { media: "(prefers-color-scheme: light)", color: "#fafafa" },
  ],
};

const themeBootScript = `(function(){try{var t=window.localStorage.getItem("pxm-theme");if(t!=="paper"&&t!=="terminal"){t="obsidian";}document.documentElement.setAttribute("data-theme",t);document.documentElement.style.colorScheme=t==="paper"?"light":"dark";}catch(e){document.documentElement.setAttribute("data-theme","obsidian");}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      data-theme="obsidian"
      className={`${inter.variable} ${jetbrains.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
      </head>
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <Header />
        <main id="main">{children}</main>
        <Footer />
      </body>
    </html>
  );
}
