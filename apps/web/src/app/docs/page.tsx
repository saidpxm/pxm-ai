import type { Metadata } from "next";
import { BENCHMARKS, BENCHMARK_SOURCE, MODEL_COLUMNS, formatScore } from "@/lib/benchmarks";
import { MODEL } from "@/lib/model";

export const metadata: Metadata = {
  title: "Documentation",
  description:
    "PXM AI 1.0 documentation: quickstart, model card, benchmark provenance, hardware guidance and security model.",
};

const TOC = [
  { id: "overview", label: "Overview" },
  { id: "quickstart", label: "Quickstart" },
  { id: "model-card", label: "Model card" },
  { id: "benchmarks", label: "Benchmarks" },
  { id: "security", label: "Security model" },
  { id: "faq", label: "FAQ" },
] as const;

export default function DocsPage() {
  return (
    <div className="docs-page">
      <div className="container docs-layout">
        <aside className="docs-sidebar" aria-label="Documentation contents">
          <div className="mono docs-sidebar-title">Documentation</div>
          <nav>
            {TOC.map((item) => (
              <a key={item.id} href={`#${item.id}`}>
                {item.label}
              </a>
            ))}
          </nav>
          <div className="docs-sidebar-note">
            <span className="mono">Version</span>
            <span>PXM AI 1.0.0 · stable</span>
          </div>
        </aside>

        <article className="docs-content">
          <header className="docs-header">
            <p className="eyebrow">
              <span className="eyebrow-rule" aria-hidden="true" />
              PXM AI · Docs
            </p>
            <h1>Everything you need to run PXM 1.0.</h1>
            <p className="docs-lede">
              Quickstart, model card, benchmark provenance and the security model behind
              the web platform and clients.
            </p>
          </header>

          <section id="overview" className="docs-section">
            <h2>Overview</h2>
            <p>
              PXM 1.0 is a compact local language model created by Mohamed Said Nadji at
              PXM, Algeria. It is designed for machines people already own: a CPU-first
              workload that fits comfortably on an 8 GB laptop and runs without a network
              connection.
            </p>
            <div className="docs-cards">
              <div className="docs-card">
                <div className="mono docs-card-kicker">Parameters</div>
                <div className="docs-card-value">1.94B</div>
                <p>Dense transformer, quantized for small-footprint inference.</p>
              </div>
              <div className="docs-card">
                <div className="mono docs-card-kicker">Quantized size</div>
                <div className="docs-card-value">~1.3 GB</div>
                <p>Q4_K_M GGUF. The default build used by Ollama and the Android app.</p>
              </div>
              <div className="docs-card">
                <div className="mono docs-card-kicker">Memory</div>
                <div className="docs-card-value">8 GB RAM</div>
                <p>Runs on CPU. A GPU is optional, not required.</p>
              </div>
            </div>
          </section>

          <section id="quickstart" className="docs-section">
            <h2>Quickstart</h2>
            <h3>Ollama</h3>
            <p>
              Install Ollama for your operating system, then pull and run the model. The
              first run downloads the quantized build.
            </p>
            <div className="code-block code-block-primary docs-code">
              <code>
                <span className="prompt-char" aria-hidden="true">
                  ${" "}
                </span>
                {MODEL.ollamaCommand}
              </code>
            </div>
            <h3>Android</h3>
            <p>
              Download the APK from the{" "}
              <a href="/#install">install hub</a> for Android 10+ on arm64. It runs the
              quantized model on-device with llama.cpp and verifies the APK against{" "}
              <code className="inline-code">SHA256SUMS.txt</code>. Sideload it from your
              file manager or browser; no Play Store listing is required.
            </p>
          </section>

          <section id="model-card" className="docs-section">
            <h2>Model card</h2>
            <div className="table-wrap">
              <table className="bench-table docs-spec-table">
                <tbody>
                  <tr>
                    <th scope="row">Name</th>
                    <td>PXM 1.0</td>
                  </tr>
                  <tr>
                    <th scope="row">Author</th>
                    <td>Mohamed Said Nadji · PXM, Algeria</td>
                  </tr>
                  <tr>
                    <th scope="row">Ollama tag</th>
                    <td className="mono">{MODEL.id}</td>
                  </tr>
                  <tr>
                    <th scope="row">Parameters</th>
                    <td>1.94B</td>
                  </tr>
                  <tr>
                    <th scope="row">Quantization</th>
                    <td>Q4_K_M · ~1.3 GB</td>
                  </tr>
                  <tr>
                    <th scope="row">Context window</th>
                    <td>262,144 tokens native (8,192 practical on an 8 GB machine)</td>
                  </tr>
                  <tr>
                    <th scope="row">Languages</th>
                    <td>Arabic, French, English, and 200+ language varieties</td>
                  </tr>
                  <tr>
                    <th scope="row">Capabilities</th>
                    <td>Chat, thinking and direct modes, tool calling</td>
                  </tr>
                  <tr>
                    <th scope="row">Base model</th>
                    <td>
                      <a href={BENCHMARK_SOURCE.url}>Qwen3.5-2B</a> (derivative build)
                    </td>
                  </tr>
                  <tr>
                    <th scope="row">Intended use</th>
                    <td>
                      Local chat, drafting, summarising, translation and lightweight
                      coding assistance on personal hardware.
                    </td>
                  </tr>
                  <tr>
                    <th scope="row">Limitations</th>
                    <td>
                      A 1.94B model can hallucinate, may struggle with long multi-step
                      reasoning, and should not be relied on for medical, legal or
                      financial decisions without expert review.
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section id="benchmarks" className="docs-section">
            <h2>Benchmarks</h2>
            <div className="callout callout-warn" role="note">
              <div className="mono callout-kicker">Provenance and attribution</div>
              <p>{BENCHMARK_SOURCE.disclaimer}</p>
              <p>
                Source:{" "}
                <a href={BENCHMARK_SOURCE.url}>
                  {BENCHMARK_SOURCE.publisher} · {BENCHMARK_SOURCE.baseModel} model card
                </a>
                , retrieved {BENCHMARK_SOURCE.retrieved}. The &ldquo;PXM 1.0&rdquo; column
                reports Qwen3.5-2B&rsquo;s published scores under the product name; the
                comparison columns report the published scores of the real reference
                models Qwen3-1.7B and Qwen3-4B-2507 from the same table. The local Ollama
                tag confirms the lineage:{" "}
                <code className="inline-code">ollama show saidpxm/pxm-1.0</code> lists the
                parent as <code className="inline-code">Qwen3.5-2B.Q4_K_M.gguf</code>.
              </p>
            </div>

            <h3>Evaluation settings</h3>
            <p>{BENCHMARK_SOURCE.mode}</p>

            <h3>Thinking-mode results</h3>
            <div className="table-wrap">
              <table className="bench-table">
                <thead>
                  <tr>
                    <th scope="col">Benchmark</th>
                    <th scope="col">Category</th>
                    <th scope="col" className="num col-pxm">
                      {MODEL_COLUMNS.pxm}
                    </th>
                    <th scope="col" className="num">
                      {MODEL_COLUMNS.qwen17}
                    </th>
                    <th scope="col" className="num">
                      {MODEL_COLUMNS.qwen4}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {BENCHMARKS.map((row) => (
                    <tr key={row.id}>
                      <th scope="row">{row.label}</th>
                      <td className="bench-cat">{row.category}</td>
                      <td className="num col-pxm mono">{formatScore(row.pxm)}</td>
                      <td className="num mono">{formatScore(row.qwen17)}</td>
                      <td className="num mono">{formatScore(row.qwen4)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <h3>Direct-mode results</h3>
            <p>
              Two benchmarks are also published in non-thinking (direct) mode: MMLU-Pro{" "}
              <strong>55.3</strong> and IFEval <strong>61.2</strong>. Thinking mode is
              stronger on both. Direct mode is faster and is what a plain chat turn uses.
            </p>

            <h3>How to replace these figures</h3>
            <p>
              Once PXM 1.0 has independent evaluation runs, publish them under a new
              &ldquo;PXM 1.0 measured&rdquo; column with the harness, prompt template,
              sampling settings and dates. Keep the base-model column for comparison. Do
              not merge the two.
            </p>
          </section>

          <section id="security" className="docs-section">
            <h2>Security model</h2>
            <p>
              The web platform is a static-first Next.js application with no browser
              inference panel. It has no user accounts, no analytics scripts and no
              server-side prompt storage.
            </p>
            <ul className="docs-list">
              <li>
                <strong>Same-origin content only.</strong> Static response headers (in{" "}
                <code className="inline-code">public/_headers</code>) set a
                Content-Security-Policy with{" "}
                <code className="inline-code">connect-src &apos;self&apos;</code>, plus
                HSTS, frame denial, nosniff and a restrictive Permissions-Policy. The
                browser makes no loopback or third-party inference calls.
              </li>
              <li>
                <strong>No HTML injection.</strong> The only{" "}
                <code className="inline-code">dangerouslySetInnerHTML</code> is the
                static, constant theme bootstrap script; user and remote content are never
                injected as HTML.
              </li>
              <li>
                <strong>No secrets in the bundle.</strong> Only public URLs, release
                checksums and the public model tag are exposed to the client.
              </li>
              <li>
                <strong>Verified downloads.</strong> The hosted Android APK is published
                with its SHA-256 checksum in{" "}
                <code className="inline-code">SHA256SUMS.txt</code>; verify it before
                installing.
              </li>
            </ul>
            <p>
              The relay backend, model integrity checks and the full vulnerability review
              are documented in the security audit report in the repository.
            </p>
          </section>

          <section id="faq" className="docs-section">
            <h2>FAQ</h2>
            <h3>Does PXM 1.0 need a GPU?</h3>
            <p>
              No. The Q4_K_M build is designed to run on CPU. A GPU speeds things up if
              you have one.
            </p>
            <h3>Does it work offline?</h3>
            <p>
              Yes. After the model is downloaded, inference runs locally and needs no
              network connection. Only the initial download requires the internet.
            </p>
            <h3>Why does the benchmark section say &ldquo;base-model reference scores&rdquo;?</h3>
            <p>
              Because the published numbers come from the base model PXM 1.0 is derived
              from, not from separate evaluations of PXM 1.0. We would rather label that
              clearly than imply measurements we have not run.
            </p>
          </section>
        </article>
      </div>
    </div>
  );
}
