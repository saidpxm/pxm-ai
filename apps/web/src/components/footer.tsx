import { FOOTER_LINKS, SITE } from "@/lib/site";
import { Logo } from "./logo";

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="container footer-main">
        <div className="footer-brand">
          <a className="brand" href="/" aria-label="PXM AI home">
            <Logo size={26} />
            <span className="brand-word">
              PXM<span className="brand-word-dim">AI</span>
            </span>
          </a>
          <p>
            A small, capable local model built in Algeria. Runs on your laptop, answers
            on your terms.
          </p>
          <p className="footer-author mono">
            Mohamed Said Nadji · {SITE.location}
          </p>
        </div>

        <div className="footer-col">
          <h2 className="footer-heading mono">Product</h2>
          <ul>
            {FOOTER_LINKS.product.map((link) => (
              <li key={link.href}>
                <a href={link.href}>{link.label}</a>
              </li>
            ))}
          </ul>
        </div>

        <div className="footer-col">
          <h2 className="footer-heading mono">Resources</h2>
          <ul>
            {FOOTER_LINKS.resources.map((link) => (
              <li key={link.href}>
                <a href={link.href}>{link.label}</a>
              </li>
            ))}
          </ul>
        </div>

        <div className="footer-col">
          <h2 className="footer-heading mono">Project</h2>
          <ul>
            {FOOTER_LINKS.project.map((link) => (
              <li key={link.href}>
                <a href={link.href}>{link.label}</a>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="container footer-bottom">
        <p>
          © 2026 PXM · PXM AI is an independent project by Mohamed Said Nadji.
        </p>
        <p className="footer-provenance">
          Benchmark figures are base-model reference scores, not independent PXM 1.0
          evaluations. <a href="/docs#benchmarks">Methodology</a>.
        </p>
      </div>
    </footer>
  );
}
