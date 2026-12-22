# PXM AI — benchmark research and provenance

Research date: **22 December 2026**.

## Source

- **Upstream base model:** Qwen3.5-2B
- **Publisher:** Qwen team (Alibaba)
- **Model card:** <https://huggingface.co/Qwen/Qwen3.5-2B>
- **Confirmed locally:** `ollama show saidpxm/pxm-1.0` reports `parent_model: Qwen3.5-2B.Q4_K_M.gguf`, family `qwen35`, 1.9B reported parameter count, Q4_K_M, 262,144 context length, capabilities `completion`, `tools`, `thinking`.
- **Reference models in the same table:** Qwen3-1.7B and Qwen3-4B-2507.

PXM 1.0 is a derivative build of Qwen3.5-2B. The figures below are the **base model's published results**, not independent evaluations of PXM 1.0.

## What the site displays

- Landing page: a 14-row thinking-mode table and six featured bar groups, labelled **PXM 1.0**, **Qwen3-1.7B**, and **Qwen3-4B-2507**.
- Every chart and table is followed by a visible note: *base-model reference scores, not independent PXM 1.0 evaluation runs*, with a link to `/docs#benchmarks`.
- The docs page names the base model, publisher, reference models, retrieval date, evaluation settings, and local parent-model confirmation.
- Release metadata and model names are never used to imply the scores were measured on the PXM build.

### Requested benchmarks that are not in the official card

The brief asked for MMLU-Pro, GSM8K, MATH, HumanEval, IFEval, and multilingual results. The official Qwen3.5-2B model card publishes **MMLU-Pro, IFEval, and multilingual results**, but **does not publish GSM8K, MATH, or HumanEval** for this model. Those three rows are therefore omitted rather than fabricated. PolyMATH is the card's multilingual math benchmark; HMMT is its competition-math benchmark.

## Language benchmarks

### Thinking mode (used on the site)

| Benchmark | Category | Qwen3.5-2B | Qwen3-1.7B | Qwen3-4B-2507 |
| --- | --- | ---: | ---: | ---: |
| MMLU-Pro | Reasoning / knowledge | 66.5 | 56.5 | 74.0 |
| MMLU-Redux | Reasoning / knowledge | 79.6 | 73.9 | 86.1 |
| C-Eval | Knowledge (Chinese) | 73.2 | 68.1 | 82.2 |
| SuperGPQA | Reasoning | 37.5 | 31.2 | 47.8 |
| GPQA | Science reasoning | 51.6 | 40.1 | 65.8 |
| IFEval | Instruction following | 78.6 | 72.5 | 87.4 |
| IFBench | Instruction following | 41.3 | 26.7 | 50.4 |
| MultiChallenge | Instruction following | 33.7 | 27.2 | 41.7 |
| AA-LCR | Long context | 25.6 | 6.7 | 32.0 |
| LongBench v2 | Long context | 38.7 | 26.5 | 42.8 |
| HMMT Feb 25 | Competition math | 22.9 | 10.2 | 57.5 |
| HMMT Nov 25 | Competition math | 19.6 | 8.9 | 69.6 |
| BFCL-V4 | Tool use / agents | 43.6 | not published | 39.9 |
| TAU2-Bench | Agents | 48.8 | not published | 43.2 |
| MMMLU | Multilingual | 63.1 | 57.0 | 70.8 |
| MMLU-ProX | Multilingual (29 languages) | 52.3 | 49.4 | 62.4 |
| NOVA-63 | Multilingual | 46.4 | 40.3 | 47.1 |
| INCLUDE | Multilingual | 55.4 | 51.8 | 64.4 |
| Global PIQA | Multilingual commonsense | 69.3 | 63.1 | 73.5 |
| PolyMATH | Multilingual math | 26.1 | 25.2 | 46.2 |
| WMT24++ | Translation (55 languages) | 45.8 | 39.3 | 58.9 |
| MAXIFE | Multilingual instruction following | 60.6 | 50.7 | 72.1 |

Model-card notes:

- TAU2-Bench follows the official setup except the airline domain, where the fixes proposed in the Claude Opus 4.5 system card are applied.
- MMLU-ProX is averaged over 29 languages.
- WMT24++ is a harder, rebalanced subset of WMT24, averaged over 55 languages with XCOMET-XXL.
- MAXIFE is accuracy over English plus multilingual original prompts (23 settings).

### Direct / non-thinking mode

Only six language numbers are published for this mode. Reference columns are not given in the card, so the site does not compare them.

| Benchmark | Qwen3.5-2B direct |
| --- | ---: |
| MMLU-Pro | 55.3 |
| MMLU-Redux | 69.2 |
| C-Eval | 65.2 |
| SuperGPQA | 30.4 |
| IFEval | 61.2 |
| MMMLU | 56.9 |

### Evaluation settings

- Thinking mode: `top_p=0.95`, `top_k=20`, `presence_penalty=1.5`, `temperature=1.0`.
- Non-thinking mode: `top_p=0.8`, `top_k=20`, `presence_penalty=1.5`, `temperature=0.7`.
- Vision benchmarks are out of scope for the chat product and are not shown.

## Mapping to PXM 1.0

| Research name | Site column |
| --- | --- |
| Qwen3.5-2B | PXM 1.0 (published base-model scores) |
| Qwen3-1.7B | Qwen3-1.7B |
| Qwen3-4B-2507 | Qwen3-4B-2507 |

The **PXM 1.0** column is a product label for Qwen3.5-2B's published scores; the comparison columns name the real reference models. This does not make any score a measurement of PXM 1.0.

## Rules for future updates

1. When PXM 1.0 has its own runs, add a separate **PXM 1.0 measured** column with harness, prompt template, sampling settings, date, and evaluator. Keep the base-model column for comparison.
2. Never mix base-model and measured figures in one column.
3. Keep the provenance note attached to every chart, table, and exported figure.
4. Update `docs/benchmarks.md`, `NOTICE`, and `apps/web/src/lib/benchmarks.ts` together.
5. If the base model or quantization changes, re-verify `ollama show` and refresh all numbers; do not carry figures across a model change silently.
