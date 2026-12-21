/** The sign-in server for agents: Better Auth's OAuth provider and Client ID Metadata Documents,
 *  the WizeWorks standard. Nothing of the protocol is hand-written here. ADR-139. */
import { getOAuthProviderState, oauthProvider } from "@better-auth/oauth-provider";
import { cimd } from "@better-auth/cimd";
import {
  ACCESS_PREFIX, appUrl, DAY, GRANT_CLAIM, HOUR, mcpResources, OAUTH_SCOPES, REFRESH_PREFIX,
} from "./config";
import { pendingChoice } from "./grants";
import { agentPlugin, words } from "./oauth-hooks";
import { fetchDocument } from "./verify";

/** The choice of the browser that consents. Two agents may ask at once in two tabs, so the
 *  client counts too. "Show no page" gets no choice, so it ends as `consent_required`. */
async function choiceBehind(sessionId: string): Promise<string | undefined> {
  const query = new URLSearchParams((await getOAuthProviderState())?.query);
  const clientId = query.get("client_id");
  if (!clientId || words(query.get("prompt")).includes("none")) return undefined;
  return pendingChoice(sessionId, clientId);
}

/** Per address, and Claude and other hosted agents share a few of those. */
const RATE_LIMIT = {
  token: { window: 60, max: 600 },
  register: { window: 60, max: 60 },
  authorize: { window: 60, max: 60 },
};

const provider = () => {
  const consentPage = `${appUrl()}/oauth/consent`;
  return oauthProvider({
    scopes: OAUTH_SCOPES,
    loginPage: `${appUrl()}/oauth/sign-in`,
    consentPage,
    // Opaque tokens: every call reads the database, so a disconnect counts at once.
    disableJwtPlugin: true,
    grantTypes: ["authorization_code", "refresh_token"],
    allowDynamicClientRegistration: true,
    allowUnauthenticatedClientRegistration: true,
    clientRegistrationDefaultApplicationType: "infer",
    clientRegistrationDefaultResources: mcpResources(),
    resources: mcpResources().map((identifier) => ({
      identifier, name: "Jotacular", allowedScopes: OAUTH_SCOPES,
    })),
    resourceSeedMode: "merge",
    // Every spelling is the one server. The default ties a client to those it registered with.
    enforcePerClientResources: false,
    accessTokenExpiresIn: HOUR,
    refreshTokenExpiresIn: 30 * DAY,
    // A refresh whose answer got lost may be sent again. Later reuse is theft: `reuseHook`.
    refreshTokenReuseInterval: 30,
    clientPrivileges: () => false,
    postLogin: {
      page: consentPage,
      shouldRedirect: () => false,
      consentReferenceId: ({ session }) => choiceBehind(session.id),
    },
    customAccessTokenClaims: ({ referenceId }) =>
      referenceId ? { [GRANT_CLAIM]: referenceId } : {},
    prefix: { opaqueAccessToken: ACCESS_PREFIX, refreshToken: REFRESH_PREFIX },
    rateLimit: RATE_LIMIT,
  });
};

export const agentPlugins = () =>
  [
    provider(),
    // The fetch refuses private addresses and follows no redirect. While a client's own site
    // is down, its last good document counts for a day.
    cimd({
      fetchClientMetadataResource: fetchDocument,
      metadataRevalidationInterval: "60m",
      metadataStaleIfError: "24h",
    }),
    agentPlugin,
  ] as const;
