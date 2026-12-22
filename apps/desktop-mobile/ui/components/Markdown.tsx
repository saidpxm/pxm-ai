import { useState, type ReactNode } from "react";

/**
 * Minimal, sanitising markdown renderer. Everything is emitted as React text
 * nodes and elements; raw HTML in model output is never interpreted and no
 * dangerouslySetInnerHTML is involved anywhere in the client.
 */

const MAX_RENDER_CHARS = 200_000;

export type Block =
  | { kind: "code"; lang: string; text: string }
  | { kind: "heading"; level: number; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "quote"; text: string }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "rule" };

function isSafeLink(url: string): boolean {
  if (url.length === 0 || url.length > 2048) return false;
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}

const LIST_ITEM = /^\s*(?:([-*+])|(\d+)[.)])\s+(.*)$/;
const HEADING = /^(#{1,4})\s+(.+?)\s*#*\s*$/;
const RULE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const FENCE = /^\s*```([A-Za-z0-9_+.#-]*)\s*$/;

export function parseMarkdown(source: string): Block[] {
  const lines = source.slice(0, MAX_RENDER_CHARS).replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";

    const fence = FENCE.exec(line);
    if (fence) {
      const lang = fence[1] ?? "";
      const code: string[] = [];
      i += 1;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i] ?? "")) {
        code.push(lines[i] ?? "");
        i += 1;
      }
      i += 1;
      blocks.push({ kind: "code", lang, text: code.join("\n") });
      continue;
    }

    if (/^\s*$/.test(line)) {
      i += 1;
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push({ kind: "heading", level: (heading[1] ?? "#").length, text: heading[2] ?? "" });
      i += 1;
      continue;
    }

    if (RULE.test(line)) {
      blocks.push({ kind: "rule" });
      i += 1;
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      const quote: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i] ?? "")) {
        quote.push((lines[i] ?? "").replace(/^\s*>\s?/, ""));
        i += 1;
      }
      blocks.push({ kind: "quote", text: quote.join("\n") });
      continue;
    }

    const listStart = LIST_ITEM.exec(line);
    if (listStart) {
      const ordered = listStart[2] !== undefined;
      const items: string[] = [];
      while (i < lines.length) {
        const match = LIST_ITEM.exec(lines[i] ?? "");
        if (!match || (match[2] !== undefined) !== ordered) break;
        let item = match[3] ?? "";
        i += 1;
        while (
          i < lines.length &&
          /^\s{2,}\S/.test(lines[i] ?? "") &&
          !LIST_ITEM.test(lines[i] ?? "")
        ) {
          item += ` ${(lines[i] ?? "").trim()}`;
          i += 1;
        }
        items.push(item);
      }
      blocks.push({ kind: "list", ordered, items });
      continue;
    }

    const paragraph: string[] = [line];
    i += 1;
    while (
      i < lines.length &&
      !/^\s*$/.test(lines[i] ?? "") &&
      !FENCE.test(lines[i] ?? "") &&
      !HEADING.test(lines[i] ?? "") &&
      !/^\s*>\s?/.test(lines[i] ?? "") &&
      !LIST_ITEM.test(lines[i] ?? "") &&
      !RULE.test(lines[i] ?? "")
    ) {
      paragraph.push(lines[i] ?? "");
      i += 1;
    }
    blocks.push({ kind: "paragraph", text: paragraph.join("\n") });
  }

  return blocks;
}

function renderInline(text: string, depth = 0, counter = { n: 0 }): ReactNode[] {
  if (depth > 4) return [text];
  const nodes: ReactNode[] = [];
  const nextKey = (prefix: string) => `${prefix}-${depth}-${(counter.n += 1)}`;
  let buffer = "";
  let i = 0;

  const flush = () => {
    if (buffer) {
      nodes.push(buffer);
      buffer = "";
    }
  };

  while (i < text.length) {
    const ch = text[i] ?? "";

    if (ch === "`") {
      const end = text.indexOf("`", i + 1);
      if (end > i + 1) {
        flush();
        nodes.push(
          <code key={nextKey("code")} className="md-code-inline">
            {text.slice(i + 1, end)}
          </code>,
        );
        i = end + 1;
        continue;
      }
    }

    if (ch === "*" && text[i + 1] === "*") {
      const end = text.indexOf("**", i + 2);
      if (end > i + 2) {
        flush();
        nodes.push(
          <strong key={nextKey("strong")}>
            {renderInline(text.slice(i + 2, end), depth + 1, counter)}
          </strong>,
        );
        i = end + 2;
        continue;
      }
    }

    if (ch === "*" && text[i + 1] && !/\s/.test(text[i + 1] ?? "")) {
      const limit = Math.min(text.length, i + 2000);
      let end = -1;
      for (let j = i + 1; j < limit; j += 1) {
        if (
          text[j] === "*" &&
          text[j - 1] !== "*" &&
          text[j + 1] !== "*" &&
          text[j - 1] &&
          !/\s/.test(text[j - 1] ?? "")
        ) {
          end = j;
          break;
        }
      }
      if (end > i + 1) {
        flush();
        nodes.push(
          <em key={nextKey("em")}>{renderInline(text.slice(i + 1, end), depth + 1, counter)}</em>,
        );
        i = end + 1;
        continue;
      }
    }

    if (ch === "[") {
      const close = text.indexOf("](", i + 1);
      if (close > i + 1 && close - i < 200) {
        const end = text.indexOf(")", close + 2);
        if (end > close + 2 && end - close < 2100) {
          const label = text.slice(i + 1, close);
          const url = text.slice(close + 2, end);
          if (isSafeLink(url)) {
            flush();
            nodes.push(
              <a key={nextKey("a")} href={url} rel="noopener noreferrer nofollow" title={url}>
                {renderInline(label, depth + 1, counter)}
              </a>,
            );
            i = end + 1;
            continue;
          }
        }
      }
    }

    buffer += ch;
    i += 1;
  }

  flush();
  return nodes;
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setState("copied");
    } catch {
      setState("failed");
    }
    window.setTimeout(() => setState("idle"), 1600);
  }

  return (
    <div className="md-code">
      <div className="md-code-head">
        <span className="md-code-lang mono">{lang || "text"}</span>
        <button
          type="button"
          className="md-copy mono"
          onClick={() => void copy()}
          aria-label="Copy code block"
        >
          {state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : "Copy"}
        </button>
      </div>
      <pre className="md-code-pre" tabIndex={0}>
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function Markdown({ content }: { content: string }) {
  const blocks = parseMarkdown(content);
  return (
    <div className="md">
      {blocks.map((block, index) => {
        switch (block.kind) {
          case "code":
            return <CodeBlock key={index} lang={block.lang} code={block.text} />;
          case "heading": {
            const level = Math.min(4, Math.max(1, block.level));
            const Tag = (`h${level + 1}` as "h2" | "h3" | "h4" | "h5");
            return (
              <Tag key={index} className={`md-heading md-h${level}`}>
                {renderInline(block.text)}
              </Tag>
            );
          }
          case "quote":
            return (
              <blockquote key={index} className="md-quote">
                {renderInline(block.text)}
              </blockquote>
            );
          case "list": {
            const items = block.items.map((item, itemIndex) => (
              <li key={itemIndex}>{renderInline(item)}</li>
            ));
            return block.ordered ? (
              <ol key={index} className="md-list">
                {items}
              </ol>
            ) : (
              <ul key={index} className="md-list">
                {items}
              </ul>
            );
          }
          case "rule":
            return <hr key={index} className="md-rule" />;
          case "paragraph":
          default:
            return (
              <p key={index} className="md-p">
                {renderInline(block.kind === "paragraph" ? block.text : "")}
              </p>
            );
        }
      })}
    </div>
  );
}
