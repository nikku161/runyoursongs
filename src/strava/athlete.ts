import { stravaGet } from "./client.ts";

export interface Athlete {
  firstName: string;
  lastName: string;
  /** Display name — first name, or "First L." when both present. Falls back to "Runner". */
  displayName: string;
  /** Profile photo URL (Strava's `profile`, the larger of the two it returns), or null. */
  photoUrl: string | null;
  city: string | null;
}

interface ApiAthlete {
  firstname?: string;
  lastname?: string;
  profile?: string; // large photo URL, or "avatar/athlete/large.png" placeholder
  profile_medium?: string;
  city?: string | null;
}

/**
 * The connected athlete's public profile (name + photo) from Strava's `/athlete` endpoint —
 * available on the default `read` scope we already request. Strava returns a generic
 * "avatar/athlete/large.png" placeholder when the user has no photo; we treat that as null.
 */
export async function fetchAthlete(): Promise<Athlete> {
  const a = await stravaGet<ApiAthlete>("/athlete");
  const firstName = (a.firstname ?? "").trim();
  const lastName = (a.lastname ?? "").trim();
  const photo = a.profile ?? a.profile_medium ?? null;
  const photoUrl = photo && !photo.includes("avatar/athlete") ? photo : null;
  const displayName =
    firstName && lastName ? `${firstName} ${lastName[0]}.` : firstName || lastName || "Runner";
  return { firstName, lastName, displayName, photoUrl, city: a.city ?? null };
}
