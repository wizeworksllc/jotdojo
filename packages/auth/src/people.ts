/** A sign-in is always a person in `users`. This keeps the two in step. ADR-139. */
import type { AuthContext, BetterAuthOptions } from "better-auth";
import { upsertUserFromGoogle } from "@jotacular/domain";

type SignedInAs = {
  googleSub?: unknown; email: string; name: string; image?: string | null;
};

async function personFor(user: SignedInAs): Promise<string | null> {
  if (typeof user.googleSub !== "string") return null;
  const { id } = await upsertUserFromGoogle({
    googleSub: user.googleSub,
    email: user.email,
    displayName: user.name || null,
    avatarUrl: user.image ?? null,
  });
  return id;
}

export const peopleHooks = {
  user: {
    create: {
      /** Found by `google_sub`, so somebody who was here before keeps their id and notes. */
      before: async (user) => {
        const id = await personFor(user as SignedInAs);
        return id ? { data: { ...user, id } } : false;
      },
    },
    update: {
      /** A new name, picture or address at Google. Worth a log line, not a failed sign-in. */
      after: async (user) => {
        await personFor(user as SignedInAs).catch((err) =>
          console.error("[auth] could not update a person from Google", err));
      },
    },
  },
  account: {
    create: {
      /** We ask Google who somebody is and nothing else, so its tokens are not kept. */
      before: async (account) => ({
        data: { ...account, accessToken: null, refreshToken: null, idToken: null },
      }),
    },
  },
} satisfies BetterAuthOptions["databaseHooks"];

/** Somebody by subject, without Google: the developer sign-in and the suites. */
export async function findOrCreate(
  context: Pick<AuthContext, "internalAdapter">, who: { googleSub: string; email: string; name: string },
) {
  const known = await context.internalAdapter.findUserByEmail(who.email);
  if (known) {
    if ((known.user as SignedInAs).googleSub === who.googleSub) return known.user;
    throw new Error("That address belongs to another sign-in");
  }
  return context.internalAdapter.createUser(
    { ...who, emailVerified: true }, { method: "other" },
  );
}
