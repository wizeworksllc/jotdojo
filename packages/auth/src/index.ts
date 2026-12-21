/** Sign-in for people and agents. ADR-139, docs/06-auth.md. */
import { oauthProviderAuthServerMetadata } from "@better-auth/oauth-provider";
import type { Auth } from "./auth";
import { agentFrom, type TokenCheck } from "./verify";

export { createAuth, TABLES, type Auth } from "./auth";
export { cleanUp, startCleanup } from "./cleanup";
export {
  appUrl, DEFAULT_SCOPES, mcpResources, mcpUrl, OAUTH_SCOPES, SCOPES, type Scope,
} from "./config";
export { listConnections, revokeConnection, type Connection } from "./connections";
export { allowAgent, denyAgent, readAgentRequest, type AgentRequest } from "./consent";
export { devLoginAllowed } from "./dev";
export { type TokenCheck, type TokenRefusal } from "./verify";

/** RFC 8414: where an agent registers and sends the person. Better Auth writes it, so it cannot
 *  differ from what its endpoints do. */
export const serverMetadata = (auth: Auth, request: Request): Promise<Response> =>
  oauthProviderAuthServerMetadata(auth, {
    headers: { "access-control-allow-origin": "*" },
  })(request);

/** Whose agent this token is, read again on every call. Throws when that cannot be known. */
export async function checkAgentToken(auth: Auth, token: string): Promise<TokenCheck> {
  return agentFrom(await auth.api.verifyAgentToken({ body: { token } }));
}
