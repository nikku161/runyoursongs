/**
 * Google encoded-polyline decoding + projection to SVG, for the Running Wrapped route art.
 *
 * Strava returns each activity's route as a `summary_polyline` (an encoded string) on the summary
 * activity payload, so decoding it costs no extra API call. We overlay many routes on one card, so
 * every route is projected into the SAME geographic bounds — runs in the same city then stack into
 * the dense "all my runs" look of the reference posters.
 */

/** Decode a Google encoded polyline into [lat, lng] pairs. Empty/invalid input → []. */
export function decodePolyline(str: string | null | undefined): [number, number][] {
  if (!str) return [];
  const coords: [number, number][] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < str.length) {
    let shift = 0;
    let result = 0;
    let b: number;
    do {
      b = str.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      b = str.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;

    coords.push([lat / 1e5, lng / 1e5]);
  }
  return coords;
}

export interface Bounds {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

/** Combined lat/lng bounds across many routes. Null when there are no points. */
export function boundsOf(routes: [number, number][][]): Bounds | null {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const route of routes) {
    for (const [lat, lng] of route) {
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
    }
  }
  if (minLat === Infinity) return null;
  return { minLat, maxLat, minLng, maxLng };
}

/**
 * Project many routes into a `size`×`size` box (SVG user units), sharing one set of bounds so
 * overlapping runs line up. Longitude is scaled by cos(mean latitude) so the map isn't stretched
 * east-west. Returns one SVG `d` path string per non-empty route (routes stay separate, so the pen
 * never draws a line between two different runs). The drawing is centred and fits with `pad`.
 */
export function routesToSvgPaths(
  routes: [number, number][][],
  size: number,
  pad = 0.08,
): string[] {
  const nonEmpty = routes.filter((r) => r.length >= 2);
  const bounds = boundsOf(nonEmpty);
  if (!bounds) return [];

  const meanLat = (bounds.minLat + bounds.maxLat) / 2;
  const lngScale = Math.cos((meanLat * Math.PI) / 180) || 1;

  const spanLat = Math.max(bounds.maxLat - bounds.minLat, 1e-6);
  const spanLng = Math.max((bounds.maxLng - bounds.minLng) * lngScale, 1e-6);
  const span = Math.max(spanLat, spanLng);

  const inner = size * (1 - pad * 2);
  const scale = inner / span; // same scale on both axes → no distortion
  const drawnW = spanLng * scale;
  const drawnH = spanLat * scale;
  const offsetX = pad * size + (inner - drawnW) / 2; // centre the shorter axis
  const offsetY = pad * size + (inner - drawnH) / 2;

  const project = (lat: number, lng: number): [number, number] => {
    const x = offsetX + (lng - bounds.minLng) * lngScale * scale;
    const y = offsetY + (bounds.maxLat - lat) * scale; // flip so north is up
    return [x, y];
  };

  const paths: string[] = [];
  for (const route of nonEmpty) {
    let d = "";
    for (let i = 0; i < route.length; i++) {
      const [x, y] = project(route[i][0], route[i][1]);
      d += `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
    }
    if (d) paths.push(d);
  }
  return paths;
}

/**
 * Cap the total number of points drawn on one card by dropping intermediate points evenly from each
 * route (endpoints always kept). Keeps the SVG small enough for Satori without changing the shape.
 */
export function downsampleRoutes(
  routes: [number, number][][],
  maxTotalPoints: number,
): [number, number][][] {
  const total = routes.reduce((n, r) => n + r.length, 0);
  if (total <= maxTotalPoints) return routes;
  const keepRatio = maxTotalPoints / total;
  return routes.map((route) => {
    if (route.length <= 2) return route;
    const step = Math.max(1, Math.round(1 / keepRatio));
    const out: [number, number][] = [];
    for (let i = 0; i < route.length; i += step) out.push(route[i]);
    const last = route[route.length - 1];
    if (out[out.length - 1] !== last) out.push(last);
    return out;
  });
}
