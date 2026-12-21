import NextAuth, { type NextAuthResult } from "next-auth";
import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import { upsertUserFromGoogle } from "@jotacular/domain";
import { logAuthError } from "@/lib/auth-log";

/** Dev-only sign-in for local work before Google OAuth is configured. Never added when
 *  NODE_ENV is production, so no environment variable can switch it on in a deployment. */
const DEV_LOGIN =
  process.env.ALLOW_DEV_LOGIN === "true" && process.env.NODE_ENV !== "production";

if (process.env.ALLOW_DEV_LOGIN === "true" && process.env.NODE_ENV === "production") {
  console.error(
    "[auth] ALLOW_DEV_LOGIN is set but NODE_ENV=production, so it has been ignored. Remove it from the production environment.",
  );
}

const nextAuth = NextAuth({
  providers: [
    Google,
    ...(DEV_LOGIN
      ? [
          Credentials({
            id: "dev",
            name: "Developer sign-in",
            credentials: { email: { label: "Email", type: "email" } },
            async authorize(credentials) {
              const email = String(credentials?.email ?? "").trim().toLowerCase();
              if (!email.includes("@")) return null;
              // Namespaced subject so a dev account can never collide with a
              // real Google identity for the same address.
              const { id } = await upsertUserFromGoogle({
                googleSub: `dev:${email}`,
                email,
                displayName: email.split("@")[0] ?? email,
              });
              return { id, email, name: email.split("@")[0] ?? email };
            },
          }),
        ]
      : []),
  ],
  session: { strategy: "jwt" },
  logger: { error: logAuthError },
  // One page for both: without `error`, a failed sign-in ends on Auth.js's own HTTP 500 page.
  pages: { signIn: "/signin", error: "/signin" },
  callbacks: {
    async jwt({ token, account, profile, user }) {
      // Dev provider: authorize() already resolved our user id.
      if (account?.provider === "dev" && user?.id) {
        token.jotacularUserId = user.id;
        return token;
      }
      if (account && profile?.sub) {
        const { id } = await upsertUserFromGoogle({
          googleSub: profile.sub,
          email: String(profile.email),
          displayName: profile.name ?? null,
          avatarUrl: (profile as { picture?: string }).picture ?? null,
        });
        token.jotacularUserId = id;
      }
      return token;
    },
    async session({ session, token }) {
      if (token.jotacularUserId) {
        session.user.id = token.jotacularUserId as string;
      }
      return session;
    },
  },
});

/** Named types, because pnpm's strict layout makes next-auth's inferred ones unnameable (TS2742). */
export const handlers: NextAuthResult["handlers"] = nextAuth.handlers;
export const signIn: NextAuthResult["signIn"] = nextAuth.signIn;
export const signOut: NextAuthResult["signOut"] = nextAuth.signOut;
export const auth: NextAuthResult["auth"] = nextAuth.auth;

declare module "next-auth" {
  interface Session {
    user: { id: string; name?: string | null; email?: string | null; image?: string | null };
  }
}
