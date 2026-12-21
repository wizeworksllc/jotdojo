/** Better Auth, for people and for agents. One set-up, used by the web app (which signs people
 *  in) and by the MCP server (which checks tokens). ADR-139. */
import { betterAuth, type BetterAuthPlugin } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import * as t from "@jotacular/db";
import { appUrl, DAY } from "./config";
import { devPlugins } from "./dev";
import { agentPlugins } from "./oauth";
import { peopleHooks } from "./people";

/** Better Auth's model names, and the tables they live in. */
export const TABLES = {
  user: t.authUsers,
  session: t.authSessions,
  account: t.authAccounts,
  verification: t.authVerifications,
  oauthClient: t.authOauthClients,
  oauthResource: t.authOauthResources,
  oauthClientResource: t.authOauthClientResources,
  oauthRefreshToken: t.authOauthRefreshTokens,
  oauthAccessToken: t.authOauthAccessTokens,
  oauthConsent: t.authOauthConsents,
  oauthClientAssertion: t.authOauthClientAssertions,
};

const google = () => ({
  clientId: process.env.AUTH_GOOGLE_ID ?? "",
  clientSecret: process.env.AUTH_GOOGLE_SECRET,
  mapProfileToUser: (profile: { sub: string; name?: string }) =>
    ({ googleSub: profile.sub, name: profile.name ?? "" }),
  overrideUserInfoOnSignIn: true,
});

/** `host` is what one app needs on top, such as Next's cookies. Its plugins add no endpoints. */
export const createAuth = (host: BetterAuthPlugin[] = []) => betterAuth({
  appName: "Jotacular",
  secret: process.env.AUTH_SECRET,
  baseURL: appUrl(),
  basePath: "/api/auth",
  database: drizzleAdapter(t.db, { provider: "pg", schema: TABLES }),
  user: { additionalFields: { googleSub: { type: "string", required: false } } },
  session: { expiresIn: 30 * DAY, updateAge: DAY },
  socialProviders: { google: google() },
  account: {
    updateAccountOnSignIn: false,
    // Google's subject is the person, never the address: an address can be given to somebody
    // else, and they must not get the notes with it.
    accountLinking: { disableImplicitLinking: true },
  },
  databaseHooks: peopleHooks,
  // Caddy sets this one, and nobody outside can. X-Forwarded-For holds two addresses behind
  // Cloudflare, which Better Auth refuses, and then the whole world shares one rate limit.
  advanced: { ipAddress: { ipAddressHeaders: ["x-client-ip"] } },
  plugins: [...agentPlugins(), ...devPlugins(), ...(host as [])],
  onAPIError: { errorURL: `${appUrl()}/oauth/error` },
});

export type Auth = ReturnType<typeof createAuth>;
