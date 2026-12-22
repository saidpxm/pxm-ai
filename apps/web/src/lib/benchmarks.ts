export type BenchmarkCategory =
  | "Reasoning"
  | "Coding"
  | "Mathematics"
  | "Instruction"
  | "Multilingual"
  | "Long context"
  | "Agents";

export type BenchmarkRow = {
  id: string;
  label: string;
  shortLabel: string;
  category: BenchmarkCategory;
  /** PXM 1.0 — published Qwen3.5-2B base-model result, thinking mode. */
  pxm: number;
  /** Qwen3-1.7B — real reference model, thinking mode. */
  qwen17: number | null;
  /** Qwen3-4B-2507 — real reference model, thinking mode. */
  qwen4: number | null;
  featured: boolean;
};

export const MODEL_COLUMNS = {
  pxm: "PXM 1.0",
  qwen17: "Qwen3-1.7B",
  qwen4: "Qwen3-4B-2507",
} as const;

/**
 * Published base-model results, thinking mode.
 *
 * These numbers are not invented. They are the upstream model card's
 * reported scores for Qwen3.5-2B and the two real reference models in the
 * same family, Qwen3-1.7B and Qwen3-4B-2507. They are labelled in the
 * interface as base-model reference scores, never as independent PXM 1.0
 * evaluations.
 */
export const BENCHMARKS: BenchmarkRow[] = [
  {
    id: "mmlu-pro",
    label: "MMLU-Pro",
    shortLabel: "MMLU-Pro",
    category: "Reasoning",
    pxm: 66.5,
    qwen17: 56.5,
    qwen4: 74.0,
    featured: true,
  },
  {
    id: "gpqa",
    label: "GPQA",
    shortLabel: "GPQA",
    category: "Reasoning",
    pxm: 51.6,
    qwen17: 40.1,
    qwen4: 65.8,
    featured: true,
  },
  {
    id: "ifeval",
    label: "IFEval",
    shortLabel: "IFEval",
    category: "Instruction",
    pxm: 78.6,
    qwen17: 72.5,
    qwen4: 87.4,
    featured: true,
  },
  {
    id: "ifbench",
    label: "IFBench",
    shortLabel: "IFBench",
    category: "Instruction",
    pxm: 41.3,
    qwen17: 26.7,
    qwen4: 50.4,
    featured: false,
  },
  {
    id: "multichallenge",
    label: "MultiChallenge",
    shortLabel: "MultiChallenge",
    category: "Instruction",
    pxm: 33.7,
    qwen17: 27.2,
    qwen4: 41.7,
    featured: false,
  },
  {
    id: "mmmlu",
    label: "MMMLU",
    shortLabel: "MMMLU",
    category: "Multilingual",
    pxm: 63.1,
    qwen17: 57.0,
    qwen4: 70.8,
    featured: true,
  },
  {
    id: "mmlu-prox",
    label: "MMLU-ProX (29 languages)",
    shortLabel: "MMLU-ProX",
    category: "Multilingual",
    pxm: 52.3,
    qwen17: 49.4,
    qwen4: 62.4,
    featured: false,
  },
  {
    id: "polymath",
    label: "PolyMATH",
    shortLabel: "PolyMATH",
    category: "Mathematics",
    pxm: 26.1,
    qwen17: 25.2,
    qwen4: 46.2,
    featured: true,
  },
  {
    id: "wmt24pp",
    label: "WMT24++ (55 languages)",
    shortLabel: "WMT24++",
    category: "Multilingual",
    pxm: 45.8,
    qwen17: 39.3,
    qwen4: 58.9,
    featured: true,
  },
  {
    id: "supergpqa",
    label: "SuperGPQA",
    shortLabel: "SuperGPQA",
    category: "Reasoning",
    pxm: 37.5,
    qwen17: 31.2,
    qwen4: 47.8,
    featured: false,
  },
  {
    id: "aa-lcr",
    label: "AA-LCR",
    shortLabel: "AA-LCR",
    category: "Long context",
    pxm: 25.6,
    qwen17: 6.7,
    qwen4: 32.0,
    featured: false,
  },
  {
    id: "longbench-v2",
    label: "LongBench v2",
    shortLabel: "LongBench v2",
    category: "Long context",
    pxm: 38.7,
    qwen17: 26.5,
    qwen4: 42.8,
    featured: false,
  },
  {
    id: "bfcl-v4",
    label: "BFCL-V4",
    shortLabel: "BFCL-V4",
    category: "Agents",
    pxm: 43.6,
    qwen17: null,
    qwen4: 39.9,
    featured: false,
  },
  {
    id: "tau2-bench",
    label: "TAU2-Bench",
    shortLabel: "TAU2-Bench",
    category: "Agents",
    pxm: 48.8,
    qwen17: null,
    qwen4: 43.2,
    featured: false,
  },
];

export const FEATURED_BENCHMARKS = BENCHMARKS.filter((row) => row.featured);

export const BENCHMARK_SOURCE = {
  baseModel: "Qwen3.5-2B",
  publisher: "Qwen team",
  referenceModels: ["Qwen3-1.7B", "Qwen3-4B-2507"],
  url: "https://huggingface.co/Qwen/Qwen3.5-2B",
  retrieved: "22 December 2026",
  mode: "Thinking mode; top_p=0.95, top_k=20, presence_penalty=1.5, temperature=1.0.",
  disclaimer:
    "PXM 1.0 is a derivative build of Qwen3.5-2B. The PXM 1.0 column shows Qwen3.5-2B's published thinking-mode scores; the comparison columns show published scores for the real reference models Qwen3-1.7B and Qwen3-4B-2507. These are not independent evaluations of PXM 1.0. They will be replaced with PXM 1.0 evaluation runs when those are available.",
  shortDisclaimer:
    "Base-model reference scores, not independent PXM 1.0 evaluation runs.",
} as const;

export function formatScore(value: number | null): string {
  return value === null ? "—" : value.toFixed(1);
}
