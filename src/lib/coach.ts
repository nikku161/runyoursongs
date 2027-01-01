/**
 * Adaptive race-plan coaching via Gemini (free tier, preferred), layered on top of the
 * deterministic goal plan. Entirely optional and fault-tolerant: with no GEMINI_API_KEY, over the
 * daily spend budget, or on any error, it returns null and the plan renders without a coach note.
 * It never changes the safe deterministic structure, it only adds a short human-style note.
 *
 * Reuses the same text-generation endpoint and the same spend guardrail as vibe classification,
 * so coaching can never spike cost beyond the configured daily cap.
 */
import type { GoalCoach, RecentTraining } from "@/engine/goalPlan";
import { classifyAllowed, recordClassifyCalls } from "./usage";
import { logError } from "./log";

const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash";

export interface CoachInput {
  distanceLabel: string;
  projectedSec: number | null;
  goalSec: number;
  goalWasSuggested: boolean;
  feasibility: string;
  currentWeeklyKm: number;
  weeks: number;
  recent: RecentTraining;
}

const SYSTEM_PROMPT = `You are a supportive, concise running coach. Given an athlete's recent training and a race goal, reply with one short adaptive note and a status.

Rules:
- Reference their actual numbers (volume, trend, runs, the gap to goal).
- Two sentences maximum, encouraging and specific, plain language.
- Never give medical advice. Do not use em dashes.
- "status" is "progress" if they are training consistently and can push the plan on; "hold" if they should keep things steady as planned; "ease" if their volume jumped sharply or they are well behind and risk overreaching.

Output STRICT JSON only, no preamble: {"status":"progress"|"hold"|"ease","note":"..."}`;

function fmtTime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.round(sec % 60);
  const mm = String(m).padStart(h > 0 ? 2 : 1, "0");
  return h > 0 ? `${h}:${mm}:${String(s).padStart(2, "0")}` : `${mm}:${String(s).padStart(2, "0")}`;
}

function buildUserMessage(i: CoachInput): string {
  const lines = [
    `Race goal: ${i.distanceLabel} in ${i.weeks} weeks.`,
    i.projectedSec !== null ? `Current projected time: ${fmtTime(i.projectedSec)}.` : "No projection yet.",
    `Target time: ${fmtTime(i.goalSec)}${i.goalWasSuggested ? " (app-suggested stretch)" : " (their target)"}.`,
    `Feasibility assessment: ${i.feasibility}.`,
    `Typical weekly volume: ${i.currentWeeklyKm} km.`,
    `Last 14 days: ${i.recent.last14dKm} km over ${i.recent.runsLast14d} runs.`,
    `Previous 14 days: ${i.recent.prior14dKm} km.`,
    `Volume trend: ${i.recent.volumeTrendPct >= 0 ? "+" : ""}${i.recent.volumeTrendPct}%.`,
  ];
  return lines.join("\n");
}

function parseCoach(text: string): GoalCoach | null {
  // The model sometimes wraps JSON in a ```json fence; pull the first {...} block out.
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return null;
  let parsed: { status?: string; note?: string };
  try {
    parsed = JSON.parse(match[0]);
  } catch {
    return null;
  }
  const status = parsed.status;
  if (status !== "progress" && status !== "hold" && status !== "ease") return null;
  const note = (parsed.note ?? "").trim();
  if (!note) return null;
  // Enforce the house style on model output too: no em dashes, reasonable length.
  const clean = note.replace(/\s*—\s*/g, ", ").slice(0, 280);
  return { status, note: clean };
}

/** Generate an adaptive coach note, or null if unavailable (no key, over budget, or error). */
export async function coachNote(input: CoachInput): Promise<GoalCoach | null> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  if (!(await classifyAllowed())) return null;

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
      {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [{ role: "user", parts: [{ text: buildUserMessage(input) }] }],
          generationConfig: { maxOutputTokens: 300, temperature: 0.7 },
        }),
      },
    );
    if (!res.ok) {
      logError("coach/gemini", new Error(`${res.status}: ${await res.text()}`));
      return null;
    }
    await recordClassifyCalls(1);
    const json = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const text = (json.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("");
    return parseCoach(text);
  } catch (e) {
    logError("coach/gemini", e);
    return null;
  }
}
