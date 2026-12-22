import { Benchmarks } from "@/components/benchmarks";
import { CopyButton } from "@/components/copy-button";
import { InstallHub } from "@/components/install-hub";
import { MODEL } from "@/lib/model";

const SPECS = [
  { label: "Parameters", value: "1.94B", detail: "dense transformer" },
  { label: "Quantization", value: "Q4_K_M", detail: "~1.3 GB on disk" },
  { label: "Footprint", value: "Runs on 8 GB RAM", detail: "CPU & low-RAM friendly" },
  {
    label: "Languages",
    value: "Arabic · French · English",
    detail: "and 200+ language and dialect varieties",
  },
  { label: "Context", value: "262,144 tokens", detail: "native window, 8K typical on 8 GB" },
  { label: "Runtime", value: "Ollama · Android", detail: "local on-device inference" },
] as const;

const SIGNALS = [
  "Offline by default",
  "No account required",
  "CPU first",
  "Localhost only",
  "Built in Algeria",
] as const;

export default function HomePage() {
  return (
    <>
      <section className="hero">
        <div className="container hero-grid">
          <div className="hero-copy">
            <p className="eyebrow">
              <span className="eyebrow-rule" aria-hidden="true" />
              PXM AI · Model 1.0
            </p>
            <h1>
              Small model.
              <br />
              <span className="h1-muted">Serious work.</span>
            </h1>
            <p className="hero-lede">
              PXM 1.0 is a 1.94-billion-parameter local language model built by{" "}
              <strong>Mohamed Said Nadji</strong> at PXM, Algeria. It runs on the laptop
              you already own, speaks Arabic, French and English, and never sends your
              prompts to a server.
            </p>
            <div className="hero-cta">
              <a className="btn btn-primary btn-lg" href="#install">
                Install PXM 1.0
              </a>
              <a className="btn btn-secondary btn-lg" href="#benchmarks">
                See benchmarks
              </a>
            </div>
            <div className="hero-command">
              <span className="hero-command-prompt mono" aria-hidden="true">
                $
              </span>
              <code className="mono">{MODEL.ollamaCommand}</code>
              <CopyButton value={MODEL.ollamaCommand} label="Copy" />
            </div>
          </div>

          <aside className="spec-card" id="model" aria-label="PXM 1.0 technical specification">
            <div className="spec-card-head">
              <div>
                <div className="mono spec-kicker">Model card</div>
                <h2>PXM 1.0</h2>
              </div>
              <span className="badge mono">v1.0.0</span>
            </div>

            <dl className="spec-list">
              {SPECS.map((spec) => (
                <div key={spec.label} className="spec-row">
                  <dt className="mono">{spec.label}</dt>
                  <dd>
                    <span className="spec-value">{spec.value}</span>
                    <span className="spec-detail">{spec.detail}</span>
                  </dd>
                </div>
              ))}
            </dl>

            <div className="spec-card-foot">
              <span className="status-dot status-dot-live" aria-hidden="true" />
              <span>
                Built by <strong>Mohamed Said Nadji</strong> · PXM, Algeria
              </span>
            </div>
          </aside>
        </div>

        <div className="container">
          <ul className="signal-strip" aria-label="Model principles">
            {SIGNALS.map((signal) => (
              <li key={signal}>{signal}</li>
            ))}
          </ul>
        </div>
      </section>

      <section className="section" id="benchmarks">
        <div className="container">
          <header className="section-head">
            <div className="section-index mono">
              <span>01</span>
              <span className="section-rule" aria-hidden="true" />
            </div>
            <div className="section-head-grid">
              <h2>Evaluations</h2>
              <p>
                Published scores across reasoning, instruction following, multilingual
                understanding and mathematics, set against the real reference models
                Qwen3-1.7B and Qwen3-4B-2507.
              </p>
            </div>
          </header>
          <Benchmarks />
        </div>
      </section>

      <section className="section section-alt" id="install">
        <div className="container">
          <header className="section-head">
            <div className="section-index mono">
              <span>02</span>
              <span className="section-rule" aria-hidden="true" />
            </div>
            <div className="section-head-grid">
              <h2>Install</h2>
              <p>
                One command with Ollama, or the Android APK for on-device llama.cpp.
                Both run the model locally on hardware you already own.
              </p>
            </div>
          </header>
          <InstallHub />
        </div>
      </section>
    </>
  );
}
