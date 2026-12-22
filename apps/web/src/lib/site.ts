export const SITE = {
  name: "PXM AI",
  title: "PXM AI 1.0 — a small local model that runs where you do",
  description:
    "PXM 1.0 is a 1.94B-parameter local language model by Mohamed Said Nadji at PXM, Algeria. CPU-friendly, offline-first, and multilingual. Run it with Ollama or the Android app.",
  url: "https://pxm.ai",
  author: "Mohamed Said Nadji",
  organisation: "PXM",
  location: "Algiers, Algeria",
  email: "hello@pxm.ai",
  github: "https://github.com/saidpxm",
  instagram: "https://www.instagram.com/pxm._ai/",
} as const;

export const NAV = [
  { label: "Model", href: "/#model" },
  { label: "Benchmarks", href: "/#benchmarks" },
  { label: "Install", href: "/#install" },
  { label: "Docs", href: "/docs" },
] as const;

export const FOOTER_LINKS = {
  product: [
    { label: "Model overview", href: "/#model" },
    { label: "Benchmarks", href: "/#benchmarks" },
    { label: "Download", href: "/#install" },
  ],
  resources: [
    { label: "Documentation", href: "/docs" },
    { label: "Model card", href: "/docs#model-card" },
    { label: "Benchmark methodology", href: "/docs#benchmarks" },
    { label: "Security", href: "/docs#security" },
  ],
  project: [
    { label: "GitHub", href: "https://github.com/saidpxm" },
    { label: "Instagram", href: "https://www.instagram.com/pxm._ai/" },
    { label: "Contact", href: "mailto:hello@pxm.ai" },
  ],
} as const;
