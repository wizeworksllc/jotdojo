import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { nextCookies } from "better-auth/next-js";
import { appUrl, createAuth, type Auth } from "@jotacular/auth";

let server: Auth | undefined;

/** Better Auth, made on first use: a build has no database and no secret. ADR-139. */
export const authServer = (): Auth => (server ??= createAuth([nextCookies()]));

export type SignedIn = {
  user: { id: string; name: string; email: string; image?: string | null };
};

/** Who is signed in, or null. Only an action may renew the session: a page cannot set the
 *  cookie, and a session renewed without its cookie still ends for the person. */
export async function auth(): Promise<SignedIn | null> {
  const sent = await headers();
  return authServer().api.getSession({
    headers: sent, query: { disableRefresh: !sent.has("next-action") },
  });
}

/** Where a sign-in ends, on this host. Absolute, so any path of ours passes the origin check. */
const here = (path: string) => new URL(path, appUrl()).toString();

export async function signInWithGoogle(next: string): Promise<never> {
  const failed = new URLSearchParams(next === "/" ? {} : { next });
  const { url } = await authServer().api.signInSocial({
    headers: await headers(),
    body: {
      provider: "google",
      callbackURL: here(next),
      errorCallbackURL: here(`/signin?${failed}`),
    },
  });
  redirect(url ?? "/signin?error=unavailable");
}

/** Local work only. The endpoint does not exist in production. */
export async function signInAsDeveloper(email: string, next: string): Promise<never> {
  await authServer().api.devSignIn({ headers: await headers(), body: { email } });
  redirect(next);
}

export async function signOut(): Promise<never> {
  await authServer().api.signOut({ headers: await headers() });
  redirect("/signin");
}
