/** What a bearer token is worth, and why it is not. */
import {
  getOAuthProviderApi, type ClientMetadataResourceFetch,
} from "@better-auth/oauth-provider";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { createAuthEndpoint, isAPIError } from "better-auth/api";
import type { Actor } from "@jotacular/domain";
import { z } from "zod";
import { ACCESS_PREFIX, GRANT_CLAIM, HOUR, MCP_SCOPE, mcpResources } from "./config";
import { clientOfToken, openGrant } from "./grants";

/** Every token check looks the client up, and VS Code's document says `no-store`: a fetch per
 *  call, and refusals past Better Auth's limit. So a good document is kept for an hour. */
export const fetchDocument: ClientMetadataResourceFetch = async (...args) => {
  const answer = await fetchClientMetadataResource(...args);
  if (answer.status !== 200 && answer.status !== 304) return answer;
  const headers = new Headers(answer.headers);
  for (const name of ["age", "date", "expires", "vary"]) headers.delete(name);
  headers.set("cache-control", `max-age=${HOUR}`);
  return new Response(answer.status === 304 ? null : answer.body, { status: answer.status, headers });
};

/** The claims of an active access token, or null. ONLY a refused token is null: a client that
 *  hears "bad token" throws good ones away, so a lost database or client lookup must throw. */
export const verifyToken = createAuthEndpoint(
  "/mcp/verify",
  { method: "POST", body: z.object({ token: z.string() }), metadata: { SERVER_ONLY: true } },
  async (ctx) => {
    const options = ctx.context.getPlugin("oauth-provider")?.options;
    if (!options) throw new Error("The OAuth provider plugin is missing");
    const provider = getOAuthProviderApi(ctx, options);
    const { token } = ctx.body;
    try {
      return ctx.json(await provider.requireActiveAccessToken(token) as Record<string, unknown>);
    } catch (error) {
      if (!isAPIError(error)) throw error;
      // Better Auth also says "invalid" when it could not read the client's document.
      const hash = await provider.hashToken(token.slice(ACCESS_PREFIX.length), "access_token");
      const clientId = await clientOfToken(hash);
      if (clientId) await provider.getClient(clientId);
      return ctx.json(null);
    }
  },
);

/** Two answers, because the fixes are opposite: `wrong_server` means correct the address,
 *  `not_current` means stop asking with this token. Issue 024. */
export type TokenRefusal = "wrong_server" | "not_current";
export type TokenCheck = { ok: true; actor: Actor } | { ok: false; why: TokenRefusal };

const refuse = (why: TokenRefusal): TokenCheck => ({ ok: false, why });

/** From claims to an agent. The audience check is what stops a sibling's token here. RFC 8707. */
export async function agentFrom(claims: Record<string, unknown> | null): Promise<TokenCheck> {
  if (!claims) return refuse("not_current");
  const audiences = claims.aud === undefined ? [] : [claims.aud].flat();
  if (!audiences.every((a) => mcpResources().includes(String(a)))) return refuse("wrong_server");

  const { sub, client_id: clientId, [GRANT_CLAIM]: grantId, scope } = claims;
  if (typeof sub !== "string" || typeof clientId !== "string" || typeof grantId !== "string") {
    return refuse("not_current");
  }
  if (!String(scope ?? "").split(" ").includes(MCP_SCOPE)) return refuse("not_current");

  const grant = await openGrant(grantId, sub, clientId);
  if (!grant) return refuse("not_current");
  return {
    ok: true,
    actor: {
      type: "agent", userId: sub, clientId, clientRecordId: grant.mcpClientId,
      scopes: grant.scopes, spaceIds: grant.spaceIds,
    },
  };
}
