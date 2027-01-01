"use client";

import { useState } from "react";
import { BASE_PATH } from "@/lib/basePath";

type RunTypeKey = "easy" | "long" | "tempo" | "intervals";
interface PlanSession {
  runType: RunTypeKey;
  label: string;
  detail: string;
}
interface PlanWeek {
  week: number;
  focus: string;
  volumeKm: number;
  sessions: PlanSession[];
}
interface GoalCoach {
  status: "progress" | "hold" | "ease";
  note: string;
}
interface GoalPlan {
  distanceLabel: string;
  projectedSec: number | null;
  goalSec: number;
  goalWasSuggested: boolean;
  gapSec: number;
  feasibility: "already" | "on-track" | "ambitious" | "unknown";
  currentWeeklyKm: number;
  weeks: PlanWeek[];
  note: string;
  coach?: GoalCoach | null;
}

const COACH_LABEL: Record<GoalCoach["status"], string> = {
  progress: "Push on",
  hold: "Stay steady",
  ease: "Ease back",
};

const DISTANCES: { label: string; meters: number }[] = [
  { label: "5K", meters: 5000 },
  { label: "10K", meters: 10000 },
  { label: "Half", meters: 21097 },
  { label: "Marathon", meters: 42195 },
];

const FEASIBILITY: Record<GoalPlan["feasibility"], { text: string; cls: string }> = {
  already: { text: "You're already there — chase a PR", cls: "ok" },
  "on-track": { text: "On track — realistic in this block", cls: "ok" },
  ambitious: { text: "Ambitious — give it more weeks or ease the target", cls: "warn" },
  unknown: { text: "", cls: "" },
};

function fmtTime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.round(sec % 60);
  const mm = String(m).padStart(h > 0 ? 2 : 1, "0");
  return h > 0 ? `${h}:${mm}:${String(s).padStart(2, "0")}` : `${mm}:${String(s).padStart(2, "0")}`;
}

/** Parse "25:00", "1:45:00", or "25" (minutes) → seconds. Returns null if unparseable. */
function parseTime(str: string): number | null {
  const t = str.trim();
  if (!t) return null;
  const parts = t.split(":").map((p) => Number(p));
  if (parts.some((n) => Number.isNaN(n) || n < 0)) return null;
  if (parts.length === 1) return parts[0] * 60;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

/**
 * Goal planner: pick a distance (+ optional target time + weeks), get a Riegel projection of your
 * current time, the gap, and a safe week-by-week structure whose sessions map to our run types —
 * each of which can be turned into a cadence-matched playlist. Collapsed by default (no scroll cost
 * until opened). Shown once Strava is connected.
 */
export default function GoalPlanner() {
  const [open, setOpen] = useState(false);
  const [meters, setMeters] = useState(5000);
  const [goalStr, setGoalStr] = useState("");
  const [weeks, setWeeks] = useState(8);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [plan, setPlan] = useState<GoalPlan | null>(null);

  async function submit() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${BASE_PATH}/api/goal`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ distanceMeters: meters, goalSec: parseTime(goalStr), weeks }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error === "strava_not_connected" ? "Connect Strava first." : "Couldn’t build a plan — try again.");
        setPlan(null);
      } else {
        setPlan(data.plan);
      }
    } catch {
      setError("Couldn’t build a plan — try again.");
    } finally {
      setLoading(false);
    }
  }

  if (!open) {
    return (
      <button type="button" className="goal-open" onClick={() => setOpen(true)}>
        🎯 Set a race goal — get a plan
      </button>
    );
  }

  const feas = plan ? FEASIBILITY[plan.feasibility] : null;

  return (
    <div className="goal">
      <p className="eyebrow goal-eyebrow">🎯 Race goal &amp; plan</p>

      <div className="goal-dist">
        {DISTANCES.map((d) => (
          <button
            key={d.meters}
            type="button"
            className={`goal-chip${meters === d.meters ? " on" : ""}`}
            onClick={() => setMeters(d.meters)}
          >
            {d.label}
          </button>
        ))}
      </div>

      <div className="goal-row">
        <label>
          Target time <small>(optional)</small>
          <input
            type="text"
            inputMode="numeric"
            placeholder="e.g. 25:00"
            value={goalStr}
            onChange={(e) => setGoalStr(e.target.value)}
          />
        </label>
        <label>
          Weeks
          <select value={weeks} onChange={(e) => setWeeks(Number(e.target.value))}>
            {[6, 8, 10, 12].map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>
        </label>
      </div>

      <button type="button" className="btn btn-solid goal-go" onClick={submit} disabled={loading}>
        {loading ? "Building…" : "Show my plan"}
      </button>
      {error ? <p className="hint">{error}</p> : null}

      {plan ? (
        <div className="goal-result">
          {plan.projectedSec !== null ? (
            <div className="goal-proj">
              <div>
                <span className="v">{fmtTime(plan.projectedSec)}</span>
                <span className="k">projected {plan.distanceLabel} now</span>
              </div>
              <div>
                <span className="v">{fmtTime(plan.goalSec)}</span>
                <span className="k">goal{plan.goalWasSuggested ? " (suggested)" : ""}</span>
              </div>
              <div>
                <span className="v">{plan.gapSec > 0 ? fmtTime(plan.gapSec) : "—"}</span>
                <span className="k">{plan.gapSec > 0 ? "to find" : "you're ahead"}</span>
              </div>
            </div>
          ) : null}

          {feas && feas.text ? <p className={`goal-feas ${feas.cls}`}>{feas.text}</p> : null}

          {plan.coach ? (
            <div className={`goal-coach coach-${plan.coach.status}`}>
              <span className="goal-coach-badge">🏃 Coach · {COACH_LABEL[plan.coach.status]}</span>
              <p>{plan.coach.note}</p>
            </div>
          ) : null}

          <div className="goal-weeks">
            {plan.weeks.map((w) => (
              <div key={w.week} className="goal-week">
                <div className="goal-week-head">
                  <b>Wk {w.week}</b>
                  <span className="focus">{w.focus}</span>
                  <span className="vol">{w.volumeKm} km</span>
                </div>
                <div className="goal-sessions">
                  {w.sessions.map((s, i) => (
                    <span key={i} className={`goal-sess rt-${s.runType}`} title={s.detail}>
                      {s.label}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <a className="btn btn-outline goal-build" href="#build">
            Build cadence-matched playlists for these →
          </a>
          <p className="hint">{plan.note}</p>
        </div>
      ) : null}
    </div>
  );
}
