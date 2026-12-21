import type { NextRequest } from "next/server";
import { handlers } from "@/auth";
import { isEmptyCallback } from "@/lib/auth-callback";

export const { POST } = handlers;

export async function GET(req: NextRequest): Promise<Response> {
  if (isEmptyCallback(req.nextUrl)) return new Response(null, { status: 302, headers: { Location: "/signin" } });
  return handlers.GET(req);
}
