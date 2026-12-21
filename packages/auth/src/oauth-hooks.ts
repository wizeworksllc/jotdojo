/** Our four steps around Better Auth's OAuth endpoints. */
import { getOAuthProviderApi } from "@better-auth/oauth-provider";
import type { BetterAuthPlugin } from "better-auth";
import { createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { OAUTH_SCOPES, REFRESH_PREFIX } from "./config";
import { endReused, settle } from "./grants";
import { verifyToken } from "./verify";

export const words = (value: unknown): string[] =>
  typeof value === "string" ? value.split(" ").filter(Boolean) : [];

const on = (path: string) => (ctx: { path?: string }) => ctx.path === path;

/** Every sign-in asks for exactly our two scopes and always shows the consent page. Agents that
 *  knew the old server still ask for `notes:read` and friends, which are on that page now. */
const authorizeHook = {
  matcher: on("/oauth2/authorize"),
  handler: createAuthMiddleware(async (ctx) => {
    const query: Record<string, unknown> = { ...ctx.query, scope: OAUTH_SCOPES.join(" ") };
    const prompt = words(query.prompt);
    // Better Auth runs this again inside the consent. Asking there too would loop forever.
    if (ctx.request?.method === "GET" && !prompt.includes("none")) {
      const kept = prompt.filter((p) => p !== "select_account");
      query.prompt = [...new Set([...kept, "consent"])].join(" ");
    }
    return { context: { query } };
  }),
};

/** A client registered for other scopes could not ask for ours later. */
const registerHook = {
  matcher: on("/oauth2/register"),
  handler: createAuthMiddleware(async (ctx) => {
    if (typeof ctx.body?.scope !== "string") return;
    return { context: { body: { ...ctx.body, scope: OAUTH_SCOPES.join(" ") } } };
  }),
};

/** An old refresh token may be stolen. Better Auth then ends all of that person's connections
 *  with that client id, on every computer. We end the one it belongs to, before it looks. */
const reuseHook = {
  matcher: on("/oauth2/token"),
  handler: createAuthMiddleware(async (ctx) => {
    const token: unknown = ctx.body?.refresh_token;
    const options = ctx.context.getPlugin("oauth-provider")?.options;
    if (!options || typeof token !== "string" || !token.startsWith(REFRESH_PREFIX)) return;
    const provider = getOAuthProviderApi(ctx, options);
    await endReused(await provider.hashToken(token.slice(REFRESH_PREFIX.length), "refresh_token"));
  }),
};

/** The new consent exists now, so the connection it replaces ends. Cleanup retries a failure. */
const settleHook = {
  matcher: on("/oauth2/consent"),
  handler: createAuthMiddleware(async (ctx) => {
    try {
      const session = await getSessionFromCtx(ctx);
      if (session) await settle(session.user.id);
    } catch (error) {
      ctx.context.logger.error("Could not end a replaced agent connection. Will retry.", error);
    }
  }),
};

export const agentPlugin = {
  id: "jotacular-agents",
  endpoints: { verifyAgentToken: verifyToken },
  hooks: { before: [authorizeHook, registerHook, reuseHook], after: [settleHook] },
} satisfies BetterAuthPlugin;
