import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { appUrl } from "@/lib/env";

export const runtime = "nodejs";

export async function GET() {
  const session = await getSession();
  session.destroy();
  // appUrl() already includes the basePath; new URL("/", …) would strip it back to the domain root.
  return NextResponse.redirect(new URL(appUrl()));
}
