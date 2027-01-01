import type { Run } from "@/strava/activities";

/** The stats we surface on the post-run share image / card — a formatted view of one Run. */
export interface RunShare {
  id: number;
  name: string;
  dateISO: string;
  distanceKm: number;
  durationSec: number;
  paceSecPerKm: number | null;
  cadenceSpm: number | null;
  elevationMeters: number;
  /** Google-encoded route polyline, or null (treadmill/GPS-off). Powers the "route" story. */
  polyline: string | null;
  /** The run's primary Strava photo, or null (only resolved from the activity detail). */
  photoUrl: string | null;
}

export function toRunShare(run: Run): RunShare {
  const km = run.distanceMeters / 1000;
  return {
    id: run.id,
    name: run.name,
    dateISO: run.startDate,
    distanceKm: Math.round(km * 100) / 100,
    durationSec: run.movingTimeSec,
    paceSecPerKm: km > 0 ? Math.round(run.movingTimeSec / km) : null,
    cadenceSpm: run.cadenceSpm,
    elevationMeters: Math.round(run.elevationMeters),
    polyline: run.polyline,
    photoUrl: run.photoUrl,
  };
}

/** "5:24" — minutes:seconds, for a per-km pace. */
export function fmtPace(secPerKm: number | null): string {
  if (!secPerKm || secPerKm <= 0) return "—";
  return `${Math.floor(secPerKm / 60)}:${String(Math.round(secPerKm % 60)).padStart(2, "0")}`;
}

/** "1:02:15" or "42:15" — a run duration. */
export function fmtDuration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.round(sec % 60);
  const mm = String(m).padStart(h > 0 ? 2 : 1, "0");
  return h > 0 ? `${h}:${mm}:${String(s).padStart(2, "0")}` : `${mm}:${String(s).padStart(2, "0")}`;
}

/** "Mon 4 Aug" — a compact run date. */
export function fmtDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}
