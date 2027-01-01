import { redirect } from "next/navigation";
import Link from "next/link";
import { getSession } from "@/lib/session";
import { getConnectionStatus } from "@/lib/tokens";
import { userExists } from "@/lib/db";
import RunExperience from "../RunExperience";

export const dynamic = "force-dynamic";

/** True only when the current browser has BOTH providers connected. Fault-tolerant. */
async function bothConnected(): Promise<boolean> {
  try {
    const session = await getSession();
    if (!session.userId || !(await userExists(session.userId))) return false;
    const status = await getConnectionStatus(session.userId);
    return status.spotify && status.strava;
  } catch {
    return false;
  }
}

/**
 * The run builder — a connected-only surface, kept off the homepage so that "/" is
 * always the login/landing page. Anyone not connected is sent back home to connect.
 */
export default async function RunPage({
  searchParams,
}: {
  searchParams: Promise<{ demo?: string }>;
}) {
  const sp = await searchParams;
  const demo = sp.demo === "1" && process.env.NODE_ENV !== "production";
  if (!demo && !(await bothConnected())) redirect("/"); // Next applies the basePath

  return (
    <main className="app">
      <div className="hero">
        <p className="hero-tag">
          run<span>your</span>songs
        </p>
      </div>

      <div className="content">
        <p className="eyebrow">
          <Link href="/">← Home</Link>
        </p>
        <h1 className="headline">
          Your run<br />
          <span className="accent">builder</span>.
        </h1>
        <RunExperience />
      </div>
    </main>
  );
}
