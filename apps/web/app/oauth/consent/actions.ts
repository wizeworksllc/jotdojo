"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { allowAgent, denyAgent } from "@jotacular/auth";
import { Forbidden } from "@jotacular/domain";
import { authServer } from "@/auth";
import { requireActor } from "@/lib/session";

/** The answer's address, or our own page when the request is not good any more. */
async function answer(ask: () => Promise<string>): Promise<never> {
  await requireActor();
  let url: string;
  try {
    url = await ask();
  } catch (err) {
    if (!(err instanceof Forbidden)) console.error("[auth] a consent did not finish", err);
    url = "/oauth/error?error=expired";
  }
  redirect(url);
}

export async function allow(query: string, form: FormData): Promise<void> {
  const sent = await headers();
  await answer(() => allowAgent(authServer(), {
    headers: sent, query,
    scopes: form.getAll("scope").map(String),
    spaceIds: form.getAll("space").map(String),
  }));
}

export async function deny(query: string): Promise<void> {
  const sent = await headers();
  await answer(() => denyAgent(authServer(), { headers: sent, query }));
}
