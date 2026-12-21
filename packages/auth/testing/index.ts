/** Real sessions and real connected agents for the smoke suites, made through the same code
 *  as everybody's. Nothing here is a shortcut past a check. */
import { createHash, randomBytes } from "node:crypto";
import { makeSignature } from "better-auth/crypto";
import { listSpaces, asUser } from "@jotacular/domain";
import { allowAgent, appUrl, createAuth, mcpUrl, type Scope } from "../src/index";
import { findOrCreate } from "../src/people";

export const auth = createAuth();
export const REDIRECT = "https://claude.ai/api/mcp/auth_callback";

/** One person in one browser. */
export type Browser = { userId: string; cookie: string };

/** Signs somebody in, as Google would name them. Again gives a second browser. */
export async function signInAs(
  who: { googleSub: string; email: string; displayName?: string },
): Promise<Browser> {
  const context = await auth.$context;
  const { id } = await findOrCreate(context, {
    googleSub: who.googleSub, email: who.email, name: who.displayName ?? who.email,
  });
  const { token } = await context.internalAdapter.createSession(id);
  const signed = `${token}.${await makeSignature(token, context.secret)}`;
  const { name } = context.authCookies.sessionToken;
  return { userId: id, cookie: `${name}=${encodeURIComponent(signed)}` };
}

const send = (path: string, init?: RequestInit) =>
  auth.handler(new Request(`${appUrl()}/api/auth/${path}`, init));

export type Tokens = {
  access_token: string; refresh_token: string; expires_in: number; error?: string;
};
export type Answer<T> = { status: number; body: T };

async function read<T>(res: Response): Promise<Answer<T>> {
  return { status: res.status, body: await res.json().catch(() => ({})) as T };
}

export const register = async (body: Record<string, unknown>) =>
  read<{ client_id: string; error?: string }>(await send("oauth2/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token_endpoint_auth_method: "none", ...body }),
  }));

export const postToken = async (form: Record<string, string>) =>
  read<Tokens>(await send("oauth2/token", { method: "POST", body: new URLSearchParams(form) }));

export const refresh = (clientId: string, token: string) =>
  postToken({ grant_type: "refresh_token", client_id: clientId, refresh_token: token });

export const verifier = randomBytes(32).toString("base64url");
const challenge = createHash("sha256").update(verifier).digest("base64url");

/** What an agent opens in the browser. */
export const requestFor = (clientId: string, extra: Record<string, string> = {}) =>
  new URLSearchParams({
    response_type: "code", client_id: clientId, redirect_uri: REDIRECT, state: "s+1",
    code_challenge: challenge, code_challenge_method: "S256", resource: mcpUrl(), ...extra,
  });

/** Opens it, and says where the browser goes. */
export async function open(query: URLSearchParams, browser?: Browser): Promise<URL> {
  const res = await send(`oauth2/authorize?${query}`, {
    headers: browser ? { cookie: browser.cookie } : {},
  });
  return new URL(res.headers.get("location") ?? "about:blank", appUrl());
}

export type Allowed = { scopes: Scope[] | string[]; spaceIds: string[] };

/** Presses Allow on the page that `open` came to. */
export const allow = async (page: URL, browser: Browser, choice: Allowed): Promise<URL> =>
  new URL(await allowAgent(auth, {
    headers: new Headers({ cookie: browser.cookie }), query: page.search.slice(1), ...choice,
  }));

export const exchange = (clientId: string, back: URL, extra: Record<string, string> = {}) =>
  postToken({
    grant_type: "authorization_code", client_id: clientId, redirect_uri: REDIRECT,
    code: back.searchParams.get("code") ?? "", code_verifier: verifier,
    resource: mcpUrl(), ...extra,
  });

/** The whole way: a registered client, the consent, the tokens. */
export async function connectAgent(
  browser: Browser, clientId: string, choice: Partial<Allowed> = {},
): Promise<Tokens> {
  const personal = async () =>
    (await listSpaces(asUser(browser.userId))).filter((s) => s.kind === "personal").map((s) => s.id);
  const back = await allow(await open(requestFor(clientId), browser), browser, {
    scopes: choice.scopes ?? ["notes:read", "notes:comment"],
    spaceIds: choice.spaceIds ?? await personal(),
  });
  const { status, body } = await exchange(clientId, back);
  if (status !== 200) throw new Error(`No tokens: ${status} ${JSON.stringify(body)}`);
  return body;
}

export async function newClient(name: string): Promise<string> {
  const { status, body } = await register({ client_name: name, redirect_uris: [REDIRECT] });
  if (status >= 300) throw new Error(`Not registered: ${status} ${JSON.stringify(body)}`);
  return body.client_id;
}
