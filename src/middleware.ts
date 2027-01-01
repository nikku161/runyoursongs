import { NextRequest, NextResponse } from "next/server";

/**
 * Best-effort rate limit for the *public* endpoints — the share pages and the keyless
 * segregate route, which take no login and hit external APIs. In-memory + per-instance,
 * so it dampens bursts on a warm instance rather than being a hard global cap; a proper
 * global limit would need a shared store (e.g. Vercel KV). Fine at friends-scale.
 */
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 30;
const hits = new Map<string, number[]>();

function overLimit(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > MAX_PER_WINDOW;
}

export function middleware(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (overLimit(ip)) {
    return new NextResponse("Too many requests — slow down and try again shortly.", {
      status: 429,
      headers: { "Retry-After": "30" },
    });
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/p/:path*", "/api/segregate"],
};
