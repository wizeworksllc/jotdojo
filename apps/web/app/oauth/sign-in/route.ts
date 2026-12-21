import type { NextRequest } from "next/server";
import { restartQuery } from "@/lib/agent-request";

/** Better Auth sends a signed-out person here with the agent's request. They sign in, and the
 *  request then starts again. */
export async function GET(req: NextRequest): Promise<Response> {
  const next = `/api/auth/oauth2/authorize?${restartQuery(req.nextUrl.searchParams)}`;
  return new Response(null, {
    status: 302,
    headers: { Location: `/signin?${new URLSearchParams({ next })}`, "cache-control": "no-store" },
  });
}
