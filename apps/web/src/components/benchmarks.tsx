import {
  BENCHMARKS,
  BENCHMARK_SOURCE,
  FEATURED_BENCHMARKS,
  MODEL_COLUMNS,
  formatScore,
  type BenchmarkRow,
} from "@/lib/benchmarks";

function Bar({
  label,
  value,
  tone,
}: {
  label: string;
  value: number | null;
  tone: "primary" | "secondary" | "tertiary";
}) {
  return (
    <div className="bar-line">
      <span className="bar-name">{label}</span>
      <div className="bar-track" aria-hidden="true">
        {value === null ? null : (
          <span
            className={`bar-fill bar-fill-${tone}`}
            style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
          />
        )}
      </div>
      <span className="bar-number mono">
        {value === null ? "n/p" : formatScore(value)}
      </span>
    </div>
  );
}

function BarGroup({ row }: { row: BenchmarkRow }) {
  return (
    <figure className="bar-group">
      <figcaption className="bar-group-head">
        <span className="bar-group-title">{row.label}</span>
        <span className="bar-group-cat mono">{row.category}</span>
      </figcaption>
      <div
        role="img"
        aria-label={`${row.label}: ${MODEL_COLUMNS.pxm} ${formatScore(row.pxm)} percent${
          row.qwen17 === null
            ? ""
            : `, ${MODEL_COLUMNS.qwen17} ${formatScore(row.qwen17)} percent`
        }${
          row.qwen4 === null
            ? ""
            : `, ${MODEL_COLUMNS.qwen4} ${formatScore(row.qwen4)} percent`
        }`}
      >
        <Bar label={MODEL_COLUMNS.pxm} value={row.pxm} tone="primary" />
        <Bar label={MODEL_COLUMNS.qwen17} value={row.qwen17} tone="secondary" />
        <Bar label={MODEL_COLUMNS.qwen4} value={row.qwen4} tone="tertiary" />
      </div>
    </figure>
  );
}

export function Benchmarks() {
  return (
    <div className="benchmarks">
      <div className="bench-legend" aria-label="Legend">
        <span>
          <i className="legend-swatch legend-primary" aria-hidden="true" />{" "}
          {MODEL_COLUMNS.pxm}
        </span>
        <span>
          <i className="legend-swatch legend-secondary" aria-hidden="true" />{" "}
          {MODEL_COLUMNS.qwen17}
        </span>
        <span>
          <i className="legend-swatch legend-tertiary" aria-hidden="true" />{" "}
          {MODEL_COLUMNS.qwen4}
        </span>
        <span className="bench-legend-unit mono">percent · 0–100 scale</span>
      </div>

      <div className="bench-grid">
        <div className="bench-bars" aria-label="Featured benchmark comparisons">
          {FEATURED_BENCHMARKS.map((row) => (
            <BarGroup key={row.id} row={row} />
          ))}
        </div>

        <aside className="bench-aside">
          <div className="panel">
            <div className="panel-kicker mono">Reading the numbers</div>
            <h3 className="panel-title">A small model, measured honestly.</h3>
            <p className="panel-copy">
              PXM 1.0 is built for machines people already own. The comparison sets
              Qwen3.5-2B&rsquo;s base-model scores against two real models from the same
              family — Qwen3-1.7B and Qwen3-4B-2507 — so the trade-off between parameter
              count and capability is visible at a glance.
            </p>
            <dl className="bench-facts">
              <div>
                <dt className="mono">Parameter count</dt>
                <dd>1.94B</dd>
              </div>
              <div>
                <dt className="mono">Evaluation mode</dt>
                <dd>Thinking</dd>
              </div>
              <div>
                <dt className="mono">Best in table</dt>
                <dd>IFEval · 78.6</dd>
              </div>
            </dl>
          </div>

          <p className="bench-disclaimer">
            <strong>Provenance.</strong> {BENCHMARK_SOURCE.shortDisclaimer} The PXM 1.0
            column is Qwen3.5-2B&rsquo;s published score; the other columns are
            Qwen3-1.7B and Qwen3-4B-2507.{" "}
            <a href="/docs#benchmarks">Methodology and sources</a>.
          </p>
        </aside>
      </div>

      <div className="table-wrap" role="region" aria-label="Full benchmark table" tabIndex={0}>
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

      <p className="table-note">
        Thinking mode. n/p = not published in the source table. The PXM 1.0 column is
        Qwen3.5-2B&rsquo;s published base-model result; the comparison columns are
        published results for the real models Qwen3-1.7B and Qwen3-4B-2507. Higher is
        better for every row. Full provenance is documented in the{" "}
        <a href="/docs#benchmarks">benchmark methodology</a>.
      </p>
    </div>
  );
}
