import { stravaGet } from "./client.ts";

export interface Run {
  id: number;
  name: string;
  startDate: string;
  distanceMeters: number;
  movingTimeSec: number;
  /** Steps per minute (both feet). Strava reports single-leg cadence for runs; this is already *2. */
  cadenceSpm: number | null;
  /** 0/null = default run, 1 = race, 2 = long run, 3 = workout. Strava's own tag when the user sets it. */
  workoutType: number | null;
  /** Total elevation gain in metres (for the "climb" stat). Strava reports this even on flat runs (~0). */
  elevationMeters: number;
  /** Average heart rate (bpm), or null when the run had no HR sensor. Present on the summary payload,
   *  so it costs no extra API call. Powers training load and aerobic efficiency. */
  avgHeartrate: number | null;
  /** Max heart rate (bpm) for the run, or null. Best available proxy for the athlete's HRmax. */
  maxHeartrate: number | null;
  /** Google-encoded `summary_polyline` of the route, or null (treadmill/GPS-off runs). Present on
   *  the summary payload, so it costs no extra API call. Powers the Running Wrapped route art. */
  polyline: string | null;
  /** The run's primary Strava photo at the largest size, or null. Only present on the activity
   *  *detail* payload (fetchActivity), never on the summary list, so the picker can't show it. */
  photoUrl: string | null;
}

interface ApiActivity {
  id: number;
  name: string;
  type: string;
  start_date: string;
  distance: number; // meters
  moving_time: number; // seconds
  average_cadence?: number; // single-leg spm for runs
  workout_type?: number | null;
  total_elevation_gain?: number; // metres
  has_heartrate?: boolean;
  average_heartrate?: number; // bpm, only present when has_heartrate
  max_heartrate?: number; // bpm
  map?: { summary_polyline?: string | null } | null;
  // Only on the activity *detail* payload. `urls` is a size→URL map, e.g. { "100": ..., "600": ... }.
  photos?: { primary?: { urls?: Record<string, string> | null } | null; count?: number } | null;
}

/** Largest photo URL from an activity-detail `photos.primary.urls` map, or null. */
function bestPhoto(photos: ApiActivity["photos"]): string | null {
  const urls = photos?.primary?.urls;
  if (!urls) return null;
  const sizes = Object.keys(urls)
    .map(Number)
    .filter((n) => !Number.isNaN(n))
    .sort((a, b) => b - a);
  return sizes.length ? urls[String(sizes[0])] : (Object.values(urls)[0] ?? null);
}

function mapActivity(a: ApiActivity): Run {
  return {
    id: a.id,
    name: a.name,
    startDate: a.start_date,
    distanceMeters: a.distance,
    movingTimeSec: a.moving_time,
    cadenceSpm: a.average_cadence ? Math.round(a.average_cadence * 2) : null,
    workoutType: a.workout_type ?? null,
    elevationMeters: a.total_elevation_gain ?? 0,
    avgHeartrate: a.has_heartrate && a.average_heartrate ? Math.round(a.average_heartrate) : null,
    maxHeartrate: a.has_heartrate && a.max_heartrate ? Math.round(a.max_heartrate) : null,
    polyline: a.map?.summary_polyline ?? null,
    photoUrl: bestPhoto(a.photos),
  };
}

/** Fetches "Run" activities from the last `weeks` weeks, oldest-first. */
export async function fetchRecentRuns(weeks = 12): Promise<Run[]> {
  const after = Math.floor(Date.now() / 1000) - weeks * 7 * 24 * 60 * 60;
  const runs: Run[] = [];

  for (let page = 1; ; page++) {
    const batch = await stravaGet<ApiActivity[]>(
      `/athlete/activities?after=${after}&page=${page}&per_page=100`,
    );
    if (batch.length === 0) break;

    for (const a of batch) {
      if (a.type !== "Run") continue;
      runs.push(mapActivity(a));
    }

    if (batch.length < 100) break; // last page
  }

  return runs.sort((a, b) => a.startDate.localeCompare(b.startDate));
}

/** A single activity by id (for the post-run share image). Returns null if it isn't a Run. */
export async function fetchActivity(id: number): Promise<Run | null> {
  const a = await stravaGet<ApiActivity>(`/activities/${id}`);
  return a.type === "Run" ? mapActivity(a) : null;
}

/** The athlete's most recent Run (scans the latest few activities). Null if none found. */
export async function fetchLatestRun(): Promise<Run | null> {
  const batch = await stravaGet<ApiActivity[]>(`/athlete/activities?per_page=10&page=1`);
  const run = batch.find((a) => a.type === "Run");
  return run ? mapActivity(run) : null;
}

/**
 * One page of the athlete's Runs (most-recent first) for the all-time story picker. Returns the
 * runs on that page plus whether Strava had a full page of activities (so the client can offer
 * "load more"). Photos are not on this summary payload, so `photoUrl` is null here — the image
 * route fetches the detail for the chosen run. `perPage` counts activities, so a page can yield
 * fewer than `perPage` runs when it also holds rides/walks.
 */
export async function fetchRunsPage(
  page = 1,
  perPage = 30,
): Promise<{ runs: Run[]; hasMore: boolean }> {
  const batch = await stravaGet<ApiActivity[]>(
    `/athlete/activities?page=${page}&per_page=${perPage}`,
  );
  const runs = batch.filter((a) => a.type === "Run").map(mapActivity);
  return { runs, hasMore: batch.length === perPage };
}
