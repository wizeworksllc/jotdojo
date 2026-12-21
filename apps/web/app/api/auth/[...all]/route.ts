import type { NextRequest } from "next/server";
import { authServer } from "@/auth";
import { isEmptyCallback } from "@/lib/auth-callback";

/** The ONLY endpoints of Better Auth on the internet. It has many more, and everything else we
 *  use is called on the server. ADR-139. */
const PAGES = new Set(["GET callback/google", "GET oauth2/authorize"]);

/** An agent calls these from anywhere, with no cookie. */
const OPEN = new Set(["POST oauth2/token", "POST oauth2/register", "POST oauth2/revoke"]);

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "authorization, content-type, mcp-protocol-version",
};

const endpoint = (req: NextRequest, method = req.method) =>
  `${method} ${req.nextUrl.pathname.replace(/^\/api\/auth\//, "").replace(/\/$/, "")}`;

const nothing = () => Response.json({ error: "not_found" }, { status: 404 });
const postOnly = () => new Response(null, { status: 405, headers: { allow: "POST, OPTIONS" } });

export async function GET(req: NextRequest): Promise<Response> {
  if (!PAGES.has(endpoint(req))) return OPEN.has(endpoint(req, "POST")) ? postOnly() : nothing();
  if (isEmptyCallback(req.nextUrl)) {
    return new Response(null, { status: 302, headers: { Location: "/signin" } });
  }
  return authServer().handler(req);
}

export async function POST(req: NextRequest): Promise<Response> {
  if (!OPEN.has(endpoint(req))) return nothing();
  // A cookie here is a browser's, on somebody else's page. It must count for nothing.
  const headers = new Headers(req.headers);
  headers.delete("cookie");
  const answer = await authServer().handler(
    new Request(req.url, { method: "POST", headers, body: await req.text() }),
  );
  const open = new Headers(answer.headers);
  for (const [name, value] of Object.entries(CORS)) open.set(name, value);
  return new Response(answer.body, { status: answer.status, headers: open });
}

export async function OPTIONS(req: NextRequest): Promise<Response> {
  if (!OPEN.has(endpoint(req, "POST"))) return nothing();
  return new Response(null, { status: 204, headers: { ...CORS, "access-control-max-age": "86400" } });
}
