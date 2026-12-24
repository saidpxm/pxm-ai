import { LIMITS } from "@pxm/model-meta";
import { z } from "zod";

export const SKILLS_STORAGE_KEY = "pxm-client-skills-v1";
export const MAX_SKILLS = 24;
export const SKILL_LIMITS = {
  idChars: 32,
  nameChars: 40,
  descriptionChars: 140,
  instructionsChars: 1500,
} as const;

export interface Skill {
  id: string;
  name: string;
  description: string;
  instructions: string;
  enabled: boolean;
}

export const SKILL_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/;

export const DEFAULT_SKILLS: Skill[] = [
  {
    id: "reviewer",
    name: "Code reviewer",
    description: "Find bugs, edge cases, security issues and unclear code.",
    instructions:
      "Act as a careful code reviewer. Identify correctness bugs first, then security and edge cases, then clarity and naming. For every finding, say why it matters and show a concrete fix. If the code is sound, say so plainly and list what you checked.",
    enabled: true,
  },
  {
    id: "translator",
    name: "Translator",
    description: "Translate naturally across Arabic, French, English and other languages.",
    instructions:
      "Translate the user's text into the target language they request (or infer it from context). Preserve meaning, tone and formatting. When the target language is unclear, give the most likely translation and label the language. Add a short note only for idioms that do not translate literally.",
    enabled: true,
  },
  {
    id: "tutor",
    name: "Step-by-step tutor",
    description: "Teach a concept with plain language, examples and a quick check.",
    instructions:
      "Explain the topic step by step in plain language, starting from what the user already knows. Use one concrete example, avoid unnecessary jargon, and finish with one short question that checks understanding.",
    enabled: true,
  },
  {
    id: "planner",
    name: "Planner",
    description: "Turn a goal into an ordered, realistic action plan.",
    instructions:
      "Break the goal into an ordered list of concrete steps. Note assumptions, time or resource needs, risks and how to verify progress. Keep the plan realistic for the stated constraints.",
    enabled: true,
  },
];

const SkillSchema = z
  .object({
    id: z.string().regex(SKILL_ID_PATTERN),
    name: z.string().min(1).max(SKILL_LIMITS.nameChars),
    description: z.string().min(1).max(SKILL_LIMITS.descriptionChars),
    instructions: z.string().min(1).max(SKILL_LIMITS.instructionsChars),
    enabled: z.boolean(),
  })
  .strict();

const SkillsSchema = z.array(SkillSchema).max(MAX_SKILLS);

function storage(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Parses stored skills, falling back to built-ins when absent or invalid. */
export function parseSkills(raw: string | null): Skill[] {
  if (!raw) return DEFAULT_SKILLS;
  try {
    const parsed = SkillsSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return DEFAULT_SKILLS;
    const seen = new Set<string>();
    return parsed.data.filter((skill) => {
      if (seen.has(skill.id)) return false;
      seen.add(skill.id);
      return true;
    });
  } catch {
    return DEFAULT_SKILLS;
  }
}

export function loadSkills(): Skill[] {
  try {
    return parseSkills(storage()?.getItem(SKILLS_STORAGE_KEY) ?? null);
  } catch {
    return DEFAULT_SKILLS;
  }
}

export function saveSkills(skills: Skill[]): void {
  try {
    storage()?.setItem(SKILLS_STORAGE_KEY, JSON.stringify(skills.slice(0, MAX_SKILLS)));
  } catch {
    // Storage may be full or unavailable; the session keeps working in memory.
  }
}

/** Creates a safe, unique lowercase skill id from a display name. */
export function makeSkillId(name: string, existing: ReadonlyArray<Pick<Skill, "id">>): string {
  const base =
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, SKILL_LIMITS.idChars) || "skill";
  const taken = new Set(existing.map((skill) => skill.id));
  if (!taken.has(base)) return base;
  for (let index = 2; index < 1000; index += 1) {
    const suffix = `-${index}`;
    const candidate = `${base.slice(0, SKILL_LIMITS.idChars - suffix.length)}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
  throw new Error("too many skills");
}

export function validateSkill(skill: Skill): string | null {
  const parsed = SkillSchema.safeParse(skill);
  if (!parsed.success) return parsed.error.issues[0]?.message ?? "Invalid skill";
  return null;
}

export interface ResolvedSlashSkills {
  text: string;
  skills: Skill[];
}

/**
 * Parses leading slash commands such as `/reviewer /translator fix this`.
 * Unknown commands are left untouched as normal message text.
 */
export function resolveSlashSkills(
  raw: string,
  available: ReadonlyArray<Skill>,
): ResolvedSlashSkills {
  const usable = available.filter((skill) => skill.enabled);
  const byId = new Map(usable.map((skill) => [skill.id, skill]));
  const applied: Skill[] = [];
  let remaining = raw.trim();

  for (;;) {
    const match = /^\/([a-z0-9][a-z0-9-]*)(?=\s|$)/.exec(remaining);
    if (!match) break;
    const id = match[1]!;
    const skill = byId.get(id);
    if (!skill) break;
    if (!applied.some((entry) => entry.id === skill.id)) applied.push(skill);
    remaining = remaining.slice(match[0].length).trimStart();
  }

  return { text: remaining.trim(), skills: applied };
}

/**
 * Appends invoked skill instructions to the user's system prompt, staying
 * within the backend's 4000-character system prompt budget.
 */
export function composeSystemPrompt(
  basePrompt: string,
  skills: ReadonlyArray<Pick<Skill, "name" | "instructions">>,
  maxChars: number = LIMITS.systemPromptChars,
): string {
  const base = basePrompt.trim().slice(0, maxChars);
  let prompt = base;
  for (const skill of skills) {
    const header = `\n\n[Skill: ${skill.name.trim()}]\n`;
    const body = skill.instructions.trim();
    const room = maxChars - prompt.length - header.length;
    if (room <= 24) break;
    const addition = body.length <= room ? body : `${body.slice(0, Math.max(0, room - 1)).trimEnd()}…`;
    prompt += header + addition;
  }
  return prompt;
}
