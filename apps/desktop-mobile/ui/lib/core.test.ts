import { afterEach, describe, expect, it, vi } from "vitest";
import { MODEL, MODEL_SYSTEM_PROMPT, RELEASE_FILES } from "@pxm/model-meta";
import { buildHistory, conversationTitle, formatBytes, clampPercent, makeId } from "./history";
import { fetchManifestHttp, parseManifest } from "./manifest";
import { validateRemoteEndpoint } from "./remote";
import { DEFAULT_SETTINGS, parseConversations, parseSettings } from "./storage";
import { parseMarkdown } from "../components/Markdown";

const SHA = "a".repeat(64);
const MANIFEST = {
  schemaVersion: 1,
  version: MODEL.version,
  tag: "v1.0.0",
  publishedAt: "2026-12-22T00:00:00.000Z",
  model: {
    id: MODEL.id,
    file: MODEL.ggufFile,
    sha256: SHA,
    sizeBytes: 1_300_000_000,
    sourceUrl: `https://registry.ollama.ai/v2/${MODEL.id}/blobs/sha256:${"c".repeat(64)}`,
  },
  artifacts: [
    {
      id: "macos",
      file: "PXM-AI-1.0.0-aarch64.dmg",
      sha256: "b".repeat(64),
      sizeBytes: 12_000_000,
    },
  ],
};

describe("remote endpoint validation", () => {
  it("accepts a bare HTTPS origin", () => {
    expect(validateRemoteEndpoint("https://ai.example.com")).toBe("https://ai.example.com");
    expect(validateRemoteEndpoint("  https://ai.example.com/  ")).toBe("https://ai.example.com");
  });

  it("rejects plain HTTP, localhost, credentials, paths, queries and fragments", () => {
    for (const value of [
      "http://ai.example.com",
      "http://localhost:8787",
      "https://user:pass@ai.example.com",
      "https://ai.example.com/api",
      "https://ai.example.com?x=1",
      "https://ai.example.com/#frag",
      "https://ai.example.com:8443",
      "javascript:alert(1)",
      "",
    ]) {
      expect(validateRemoteEndpoint(value)).toBeNull();
    }
  });
});

describe("manifest validation", () => {
  it("accepts a valid release manifest including the macOS dmg artifact", () => {
    const parsed = parseManifest(MANIFEST);
    expect(parsed.artifacts[0]?.file).toBe("PXM-AI-1.0.0-aarch64.dmg");
    expect(RELEASE_FILES.manifest).toBe("release-manifest.json");
  });

  it("rejects unknown artifact ids and non-official model sources", () => {
    expect(() =>
      parseManifest({
        ...MANIFEST,
        artifacts: [{ ...MANIFEST.artifacts[0], id: "linux-rpm" }],
      }),
    ).toThrow();
    expect(() =>
      parseManifest({
        ...MANIFEST,
        model: { ...MANIFEST.model, sourceUrl: "https://evil.example/PXM.gguf" },
      }),
    ).toThrow();
    expect(() =>
      parseManifest({ ...MANIFEST, artifacts: [{ ...MANIFEST.artifacts[0], sha256: "xyz" }] }),
    ).toThrow();
  });
});

describe("manifest fetch redirect allowlist", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function responseWithUrl(url: string): Response {
    const response = new Response(JSON.stringify(MANIFEST), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
    Object.defineProperty(response, "url", { value: url });
    return response;
  }

  const requested = "https://github.com/saidpxm/pxm-ai/releases/latest/download/release-manifest.json";

  it("accepts an allowlisted direct response or GitHub release redirect", async () => {
    for (const finalUrl of [
      requested,
      "https://release-assets.githubusercontent.com/github-production-release-asset/123",
      "https://objects.githubusercontent.com/github-production-release-asset/456",
    ]) {
      const fetchMock = vi.fn(async () => responseWithUrl(finalUrl));
      vi.stubGlobal("fetch", fetchMock);
      const manifest = await fetchManifestHttp(requested);
      expect(manifest.version).toBe(MODEL.version);
      expect(fetchMock).toHaveBeenCalledWith(
        requested,
        expect.objectContaining({ credentials: "omit", redirect: "follow" }),
      );
    }
  });

  it("rejects responses redirected to non-allowlisted, plain-HTTP, credentialed or non-443 URLs", async () => {
    for (const finalUrl of [
      "https://evil.example/release-manifest.json",
      "http://github.com/saidpxm/pxm-ai/releases/latest/download/release-manifest.json",
      "https://user:pass@github.com/saidpxm/pxm-ai/releases/latest/download/release-manifest.json",
      "https://github.com:8443/saidpxm/pxm-ai/releases/latest/download/release-manifest.json",
    ]) {
      vi.stubGlobal("fetch", vi.fn(async () => responseWithUrl(finalUrl)));
      await expect(fetchManifestHttp(requested)).rejects.toMatchObject({
        code: "MANIFEST_UNAVAILABLE",
      });
    }
  });

  it("allows a custom configured release host and rejects insecure initial URLs before fetching", async () => {
    const custom = "https://releases.example.com/release-manifest.json";
    vi.stubGlobal("fetch", vi.fn(async () => responseWithUrl(custom)));
    expect((await fetchManifestHttp(custom)).version).toBe(MODEL.version);

    const fetchMock = vi.fn(async () => responseWithUrl(custom));
    vi.stubGlobal("fetch", fetchMock);
    for (const bad of [
      "http://releases.example.com/release-manifest.json",
      "https://user:pass@releases.example.com/release-manifest.json",
      "https://releases.example.com:8443/release-manifest.json",
    ]) {
      await expect(fetchManifestHttp(bad)).rejects.toMatchObject({ code: "MANIFEST_UNAVAILABLE" });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("history budgeting", () => {
  it("keeps the newest turns within the count and character budgets", () => {
    const turns = Array.from({ length: 25 }, (_, index) => ({
      id: `m-${index}`,
      role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
      content: `message ${index}`,
      createdAt: index,
    }));
    const history = buildHistory(turns, 20, 5000);
    expect(history).toHaveLength(20);
    expect(history[0]?.content).toBe("message 5");
    expect(history.at(-1)?.content).toBe("message 24");

    const big = [
      { id: "a", role: "user" as const, content: "x".repeat(800), createdAt: 1 },
      { id: "b", role: "assistant" as const, content: "y".repeat(800), createdAt: 2 },
      { id: "c", role: "user" as const, content: "latest", createdAt: 3 },
    ];
    expect(buildHistory(big, 20, 1000).map((turn) => turn.content)).toEqual(["y".repeat(800), "latest"]);
    expect(buildHistory(big, 20, 10)).toEqual([{ role: "user", content: "latest" }]);
  });

  it("drops empty turns, trims content and never emits a system role", () => {
    const history = buildHistory(
      [
        { id: "1", role: "user", content: "  hello  ", createdAt: 1 },
        { id: "2", role: "assistant", content: "   ", createdAt: 2 },
      ],
      20,
      4000,
    );
    expect(history).toEqual([{ role: "user", content: "hello" }]);
  });

  it("builds bounded conversation titles and formatted bytes", () => {
    expect(conversationTitle("   ")).toBe("New chat");
    expect(conversationTitle("line one\nline two")).toBe("line one line two");
    expect(conversationTitle("z".repeat(120)).length).toBeLessThanOrEqual(48);
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1_300_000_000)).toMatch(/GB$/);
    expect(formatBytes(null)).toBe("—");
    expect(clampPercent(140)).toBe(100);
    expect(clampPercent(-2)).toBe(0);
    expect(makeId("msg")).toMatch(/^msg-/);
  });
});

describe("local settings and conversations", () => {
  it("returns defaults for absent or tampered storage", () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings("{not json")).toEqual(DEFAULT_SETTINGS);
    expect(
      parseSettings(
        JSON.stringify({ ...DEFAULT_SETTINGS, mode: "remote", remoteEndpoint: "http://evil.example" }),
      ),
    ).toEqual(DEFAULT_SETTINGS);
    expect(
      parseSettings(JSON.stringify({ ...DEFAULT_SETTINGS, systemPrompt: "" })),
    ).toEqual(DEFAULT_SETTINGS);
  });

  it("accepts valid settings with a customised prompt and opt-in remote origin", () => {
    const custom = {
      ...DEFAULT_SETTINGS,
      systemPrompt: "Be brief.",
      mode: "remote" as const,
      remoteEndpoint: "https://ai.example.com",
      temperature: 0.2,
    };
    expect(parseSettings(JSON.stringify(custom))).toEqual(custom);
    expect(MODEL_SYSTEM_PROMPT).toContain("PXM AI");
  });

  it("rejects malformed conversation stores and keeps valid entries", () => {
    expect(parseConversations("[]")).toEqual([]);
    expect(parseConversations("{}")).toEqual([]);
    const valid = [
      {
        id: "conv-1",
        title: "Hello",
        messages: [{ id: "m1", role: "user", content: "Hi", createdAt: 1 }],
        createdAt: 1,
        updatedAt: 2,
      },
    ];
    expect(parseConversations(JSON.stringify(valid))).toEqual(valid);
    expect(
      parseConversations(JSON.stringify([{ ...valid[0], messages: [{ id: "m", role: "system", content: "x", createdAt: 1 }] }])),
    ).toEqual([]);
  });
});

describe("safe markdown parsing", () => {
  it("parses headings, lists, quotes, rules and fenced code", () => {
    const blocks = parseMarkdown(
      ["## Title", "", "A paragraph.", "", "- one", "- two", "", "> quoted", "", "```python", "print(1)", "```", "", "---"].join(
        "\n",
      ),
    );
    expect(blocks.map((block) => block.kind)).toEqual([
      "heading",
      "paragraph",
      "list",
      "quote",
      "code",
      "rule",
    ]);
    const code = blocks.find((block) => block.kind === "code");
    expect(code).toMatchObject({ lang: "python", text: "print(1)" });
    const list = blocks.find((block) => block.kind === "list");
    expect(list).toMatchObject({ ordered: false, items: ["one", "two"] });
  });

  it("treats raw HTML and script text as plain paragraph content", () => {
    const blocks = parseMarkdown('<img src=x onerror="alert(1)">\n<script>alert(1)</script>');
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toEqual({
      kind: "paragraph",
      text: '<img src=x onerror="alert(1)">\n<script>alert(1)</script>',
    });
  });
});
