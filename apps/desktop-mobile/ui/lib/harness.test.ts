import { describe, expect, it } from "vitest";
import { LIMITS } from "@pxm/model-meta";
import { forkConversation } from "./history";
import { DEFAULT_SKILLS, composeSystemPrompt, makeSkillId, parseSkills, resolveSlashSkills, validateSkill, type Skill } from "./skills";
import { parseConversations, type Conversation } from "./storage";
import { DEFAULT_SUBAGENT_INSTRUCTIONS, buildSubagentRequest, subagentMessageKind } from "./subagent";

function skill(overrides: Partial<Skill> & Pick<Skill, "id">): Skill {
  return {
    name: overrides.id,
    description: "Test skill",
    instructions: "Follow the test instructions.",
    enabled: true,
    ...overrides,
  };
}

describe("skills", () => {
  it("parses stored skills and falls back to built-ins for absent or invalid data", () => {
    expect(parseSkills(null)).toEqual(DEFAULT_SKILLS);
    expect(parseSkills("not json")).toEqual(DEFAULT_SKILLS);
    expect(parseSkills(JSON.stringify({}))).toEqual(DEFAULT_SKILLS);
    expect(parseSkills(JSON.stringify([{ ...DEFAULT_SKILLS[0], enabled: "yes" }]))).toEqual(DEFAULT_SKILLS);
    expect(parseSkills(JSON.stringify([{ ...DEFAULT_SKILLS[0] }, { ...DEFAULT_SKILLS[0] }]))).toEqual([
      DEFAULT_SKILLS[0],
    ]);
    const custom = skill({ id: "bug-triage", name: "Bug triage", enabled: false });
    expect(parseSkills(JSON.stringify([custom]))).toEqual([custom]);
  });

  it("validates skills against the storage limits", () => {
    expect(validateSkill(skill({ id: "custom-skill" }))).toBeNull();
    expect(validateSkill(skill({ id: "Bad ID" }))).not.toBeNull();
    expect(validateSkill(skill({ id: "bad", name: "" }))).not.toBeNull();
    expect(validateSkill(skill({ id: "bad", description: "d".repeat(141) }))).not.toBeNull();
    expect(validateSkill(skill({ id: "bad", instructions: "i".repeat(1501) }))).not.toBeNull();
  });

  it("creates safe, unique skill ids", () => {
    expect(makeSkillId("Bug Triager!", [])).toBe("bug-triager");
    expect(makeSkillId("Bug Triager", [{ id: "bug-triager" }])).toBe("bug-triager-2");
    expect(makeSkillId("Café résumé", [{ id: "cafe-resume" }])).toBe("cafe-resume-2");
    expect(makeSkillId("!!!", [])).toBe("skill");
    expect(makeSkillId("x".repeat(60), [])).toHaveLength(32);
  });

  it("resolves leading slash commands, ignores duplicates and leaves unknown text alone", () => {
    const skills = [
      skill({ id: "reviewer" }),
      skill({ id: "translator" }),
      skill({ id: "disabled", enabled: false }),
    ];
    const resolved = resolveSlashSkills("  /reviewer /translator /reviewer fix this bug", skills);
    expect(resolved.skills.map((entry) => entry.id)).toEqual(["reviewer", "translator"]);
    expect(resolved.text).toBe("fix this bug");

    const unknown = resolveSlashSkills("/unknown fix this", skills);
    expect(unknown.skills).toEqual([]);
    expect(unknown.text).toBe("/unknown fix this");

    const disabled = resolveSlashSkills("/disabled do something", skills);
    expect(disabled.skills).toEqual([]);
    expect(disabled.text).toBe("/disabled do something");

    expect(resolveSlashSkills("/reviewer", skills)).toMatchObject({ text: "", skills: [{ id: "reviewer" }] });
    expect(resolveSlashSkills("use /reviewer inline", skills)).toMatchObject({
      text: "use /reviewer inline",
      skills: [],
    });
  });

  it("composes skill instructions within the system prompt budget", () => {
    const base = "Base prompt.";
    const reviewer = DEFAULT_SKILLS.find((entry) => entry.id === "reviewer")!;
    const prompt = composeSystemPrompt(base, [reviewer]);
    expect(prompt).toContain(base);
    expect(prompt).toContain("[Skill: Code reviewer]");
    expect(prompt).toContain(reviewer.instructions);
    expect(composeSystemPrompt(base, [])).toBe(base);

    const huge = [
      skill({ id: "one", name: "One", instructions: "a".repeat(1500) }),
      skill({ id: "two", name: "Two", instructions: "b".repeat(1500) }),
      skill({ id: "three", name: "Three", instructions: "c".repeat(1500) }),
    ];
    const capped = composeSystemPrompt("p".repeat(3000), huge);
    expect(capped.length).toBeLessThanOrEqual(LIMITS.systemPromptChars);
    expect(capped.startsWith("p".repeat(3000))).toBe(true);
  });
});

describe("fork conversation", () => {
  const conversation: Conversation = {
    id: "conv-1",
    title: "Original chat",
    messages: [
      { id: "m1", role: "user", content: "one", createdAt: 1 },
      { id: "m2", role: "assistant", content: "two", createdAt: 2 },
      { id: "m3", role: "user", content: "three", createdAt: 3 },
    ],
    createdAt: 1,
    updatedAt: 3,
  };

  it("clones messages up to and including the selected message into a new conversation", () => {
    const forked = forkConversation(conversation, "m2", 99)!;
    expect(forked.id).not.toBe(conversation.id);
    expect(forked.messages.map((message) => message.content)).toEqual(["one", "two"]);
    expect(forked.messages.every((message) => !["m1", "m2"].includes(message.id))).toBe(true);
    expect(forked.createdAt).toBe(99);
    expect(forked.updatedAt).toBe(99);
    expect(forked.title).toBe("Fork · Original chat");
    expect(conversation.messages).toHaveLength(3);
    expect(forked.messages[0]).not.toBe(conversation.messages[0]);
  });

  it("returns null for a missing message and bounds long fork titles", () => {
    expect(forkConversation(conversation, "missing")).toBeNull();
    const long = forkConversation({ ...conversation, title: "t".repeat(80) }, "m1")!;
    expect(long.title.length).toBeLessThanOrEqual(80);
    expect(long.title.startsWith("Fork · t")).toBe(true);
  });
});

describe("subagent request", () => {
  it("builds an isolated request with bounded context and its own task", () => {
    const conversation: Conversation = {
      id: "conv-1",
      title: "Context",
      messages: Array.from({ length: 12 }, (_, index) => ({
        id: `m-${index}`,
        role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
        content: `turn ${index}`,
        createdAt: index,
      })),
      createdAt: 0,
      updatedAt: 12,
    };
    const request = buildSubagentRequest({
      task: "  Summarize this chat.  ",
      instructions: "",
      baseSystemPrompt: "Base prompt.",
      conversation,
      skills: [DEFAULT_SKILLS[0]!],
      temperature: 0.4,
      topP: 0.9,
      maxTokens: 512,
    });
    expect(request.systemPrompt).toContain("Base prompt.");
    expect(request.systemPrompt).toContain("[Subagent mode]");
    expect(request.systemPrompt).toContain(DEFAULT_SUBAGENT_INSTRUCTIONS);
    expect(request.systemPrompt).toContain("[Skill: Code reviewer]");
    expect(request.systemPrompt.length).toBeLessThanOrEqual(LIMITS.systemPromptChars);
    expect(request.messages.at(-1)).toEqual({ role: "user", content: "Summarize this chat." });
    expect(request.messages).toHaveLength(9);
    expect(request.messages[0]?.content).toBe("turn 4");
    expect(request.messages.every((turn) => turn.role !== ("system" as string))).toBe(true);
    expect(request).toMatchObject({ temperature: 0.4, topP: 0.9, maxTokens: 512 });
  });

  it("handles no conversation and falls back to default subagent instructions", () => {
    const request = buildSubagentRequest({
      task: "Write a haiku.",
      instructions: "   ",
      baseSystemPrompt: "Base.",
      conversation: null,
      temperature: 0.7,
      topP: 0.8,
      maxTokens: 256,
    });
    expect(request.messages).toEqual([{ role: "user", content: "Write a haiku." }]);
    expect(request.systemPrompt).toContain(DEFAULT_SUBAGENT_INSTRUCTIONS);
  });

  it("keeps subagent instructions even when the base prompt fills the budget", () => {
    const request = buildSubagentRequest({
      task: "Summarize.",
      instructions: "Focus only on risks.",
      baseSystemPrompt: "b".repeat(LIMITS.systemPromptChars),
      conversation: null,
      temperature: 0.7,
      topP: 0.8,
      maxTokens: 256,
    });
    expect(request.systemPrompt.length).toBeLessThanOrEqual(LIMITS.systemPromptChars);
    expect(request.systemPrompt).toContain("[Subagent mode]\nFocus only on risks.");
  });

  it("never treats ordinary messages as subagent results", () => {
    expect(subagentMessageKind({ id: "m", role: "assistant", content: "x", createdAt: 1 })).toBe("chat");
    expect(
      subagentMessageKind({ id: "m", role: "assistant", content: "x", createdAt: 1, kind: "subagent" }),
    ).toBe("subagent");
  });
});

describe("subagent message storage", () => {
  it("accepts subagent metadata and preserves task text", () => {
    const stored = [
      {
        id: "conv-1",
        title: "Chat",
        messages: [
          { id: "u1", role: "user", content: "Do this", createdAt: 1 },
          {
            id: "a1",
            role: "assistant",
            content: "Done",
            createdAt: 2,
            kind: "subagent",
            task: "Check the edge cases",
          },
        ],
        createdAt: 1,
        updatedAt: 2,
      },
    ];
    expect(parseConversations(JSON.stringify(stored))).toEqual(stored);
  });

  it("rejects invalid subagent metadata", () => {
    const base = {
      id: "conv-1",
      title: "Chat",
      createdAt: 1,
      updatedAt: 2,
    };
    const message = { id: "a1", role: "assistant", content: "Done", createdAt: 2, kind: "subagent" };
    expect(
      parseConversations(
        JSON.stringify([{ ...base, messages: [{ ...message, kind: "agent" }] }]),
      ),
    ).toEqual([]);
    expect(
      parseConversations(JSON.stringify([{ ...base, messages: [{ ...message, task: "" }] }])),
    ).toEqual([]);
  });
});
