/**
 * One structured JSON line per failure. Friends won't send you a stack trace — they'll
 * send "it's broken 😭" — so log enough context (scope, message, ids, status) to debug
 * their problem remotely from the Vercel logs.
 */
export function logError(scope: string, err: unknown, meta: Record<string, unknown> = {}): void {
  console.error(
    JSON.stringify({
      level: "error",
      scope,
      message: err instanceof Error ? err.message : String(err),
      ...meta,
      at: new Date().toISOString(),
    }),
  );
}
